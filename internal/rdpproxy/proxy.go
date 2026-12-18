// Package rdpproxy implements the WebSocket side of the RDCleanPath proxy used
// by the browser RDP client (ironrdp-wasm).
//
// The browser cannot open a raw TCP socket to an RDP server. The RDCleanPath
// protocol solves this: the WASM client sends a DER-encoded request containing
// the X.224 Connection Request and the destination over a WebSocket; the proxy
// connects to the RDP server, forwards the X.224 request, performs the TLS
// handshake, and returns the X.224 Connection Confirm plus the server
// certificate chain. After that, the proxy is a transparent byte relay between
// the WebSocket and the TLS connection — it never parses RDP PDUs, so NLA
// (CredSSP), graphics, clipboard and input all run end-to-end in the browser.
package rdpproxy

import (
	"crypto/tls"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gorilla/websocket"
)

const rdcleanPathVersion = 3390 // 3389 + 1

var upgrader = websocket.Upgrader{
	ReadBufferSize:  64 * 1024,
	WriteBufferSize: 64 * 1024,
	CheckOrigin:     func(r *http.Request) bool { return true },
}

// Handle upgrades an HTTP request to a WebSocket and runs the RDCleanPath
// handshake and relay. expectedToken is the SamVNC access token; it must be
// supplied either as ?token= on the WebSocket URL or as the RDCleanPath
// proxy_auth field. An empty expectedToken disables the check.
func Handle(w http.ResponseWriter, r *http.Request, expectedToken string, logf func(string, ...any)) {
	if logf == nil {
		logf = func(string, ...any) {}
	}
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		logf("rdp proxy: ws upgrade: %v", err)
		return
	}
	defer conn.Close()

	// The WASM client sends the RDCleanPath request as the first message.
	_ = conn.SetReadDeadline(time.Now().Add(20 * time.Second))
	_, data, err := conn.ReadMessage()
	if err != nil {
		logf("rdp proxy: read request: %v", err)
		return
	}
	_ = conn.SetReadDeadline(time.Time{})

	req, err := parseRequest(data)
	if err != nil {
		logf("rdp proxy: bad request: %v", err)
		_ = writeError(conn, 1, 502)
		return
	}

	if expectedToken != "" {
		tok := r.URL.Query().Get("token")
		if tok != expectedToken && req.proxyAuth != expectedToken {
			logf("rdp proxy: invalid token for destination %q", req.destination)
			_ = writeError(conn, 1, 401)
			return
		}
	}

	host, port := splitDestination(req.destination)
	if host == "" {
		logf("rdp proxy: empty destination")
		_ = writeError(conn, 1, 502)
		return
	}
	target := net.JoinHostPort(host, strconv.Itoa(port))
	logf("rdp proxy: connecting to %s", target)

	tcpConn, err := net.DialTimeout("tcp", target, 15*time.Second)
	if err != nil {
		logf("rdp proxy: dial %s: %v", target, err)
		// 1001: the target address could not be reached (DNS / refused / timeout).
		_ = writeError(conn, 1001, 502)
		return
	}
	success := false
	defer func() {
		if !success {
			_ = tcpConn.Close()
		}
	}()

	// Forward the client's X.224 Connection Request and read the server's
	// X.224 Connection Confirm (one TPKT frame) before starting TLS.
	_ = tcpConn.SetDeadline(time.Now().Add(20 * time.Second))
	if _, err := tcpConn.Write(req.x224); err != nil {
		logf("rdp proxy: send x224 to %s: %v", target, err)
		_ = writeError(conn, 1002, 502)
		return
	}
	x224Resp, err := readTPKT(tcpConn)
	if err != nil {
		logf("rdp proxy: read x224 from %s: %v", target, err)
		// 1002: the port answered but did not speak RDP.
		_ = writeError(conn, 1002, 502)
		return
	}

	tlsConn := tls.Client(tcpConn, &tls.Config{
		InsecureSkipVerify: true, // RDP servers use self-signed certificates
		ServerName:         serverName(host),
		MinVersion:         tls.VersionTLS10,
		// RDP servers (Windows Schannel) commonly fail CredSSP over TLS 1.3;
		// TLS 1.2 is the version every RDP server supports.
		MaxVersion: tls.VersionTLS12,
	})
	if err := tlsConn.Handshake(); err != nil {
		logf("rdp proxy: TLS handshake with %s failed: %v", target, err)
		// 1003: TLS negotiation failed (server may require legacy RDP security).
		_ = writeError(conn, 1003, 502)
		return
	}
	_ = tcpConn.SetDeadline(time.Time{})

	var certs [][]byte
	for _, c := range tlsConn.ConnectionState().PeerCertificates {
		certs = append(certs, c.Raw)
	}
	resp := buildResponse(target, x224Resp, certs)
	if err := conn.WriteMessage(websocket.BinaryMessage, resp); err != nil {
		logf("rdp proxy: send response: %v", err)
		return
	}
	logf("rdp proxy: %s connected (%d cert(s)), relaying", target, len(certs))
	success = true

	relay(conn, tlsConn, logf)
	logf("rdp proxy: %s session closed", target)
}

// relay copies bytes in both directions until either side closes.
func relay(ws *websocket.Conn, tlsConn *tls.Conn, logf func(string, ...any)) {
	done := make(chan struct{}, 2)

	// WebSocket -> TLS
	go func() {
		defer func() { done <- struct{}{} }()
		for {
			mt, payload, err := ws.ReadMessage()
			if err != nil {
				logf("rdp proxy relay: ws->tls ended: %v", err)
				return
			}
			if mt != websocket.BinaryMessage && mt != websocket.TextMessage {
				continue
			}
			if _, err := tlsConn.Write(payload); err != nil {
				logf("rdp proxy relay: tls write ended: %v", err)
				return
			}
		}
	}()

	// TLS -> WebSocket
	go func() {
		defer func() { done <- struct{}{} }()
		buf := make([]byte, 64*1024)
		for {
			n, err := tlsConn.Read(buf)
			if n > 0 {
				if werr := ws.WriteMessage(websocket.BinaryMessage, buf[:n]); werr != nil {
					logf("rdp proxy relay: ws write ended: %v", werr)
					return
				}
			}
			if err != nil {
				logf("rdp proxy relay: tls read ended: %v", err)
				return
			}
		}
	}()

	<-done
	_ = tlsConn.Close()
	_ = ws.Close()
}

// readTPKT reads one TPKT frame (4-byte header + payload).
func readTPKT(r io.Reader) ([]byte, error) {
	hdr := make([]byte, 4)
	if _, err := io.ReadFull(r, hdr); err != nil {
		return nil, err
	}
	if hdr[0] != 3 {
		return nil, fmt.Errorf("unexpected TPKT version %d", hdr[0])
	}
	length := int(binary.BigEndian.Uint16(hdr[2:4]))
	if length < 4 || length > 65535 {
		return nil, fmt.Errorf("invalid TPKT length %d", length)
	}
	frame := make([]byte, length)
	copy(frame, hdr)
	if _, err := io.ReadFull(r, frame[4:]); err != nil {
		return nil, err
	}
	return frame, nil
}

func splitDestination(dest string) (string, int) {
	dest = strings.TrimSpace(dest)
	if dest == "" {
		return "", 3389
	}
	if strings.HasPrefix(dest, "[") {
		if end := strings.Index(dest, "]"); end > 0 {
			host := dest[1:end]
			rest := dest[end+1:]
			if strings.HasPrefix(rest, ":") {
				if p, err := strconv.Atoi(rest[1:]); err == nil && p > 0 && p < 65536 {
					return host, p
				}
			}
			return host, 3389
		}
	}
	if host, portStr, err := net.SplitHostPort(dest); err == nil {
		if p, err := strconv.Atoi(portStr); err == nil && p > 0 && p < 65536 {
			return host, p
		}
		return host, 3389
	}
	return dest, 3389
}

func serverName(host string) string {
	// SNI must not be an IP literal, but setting it is harmless; clear it when
	// the host is an IP address.
	if net.ParseIP(host) != nil {
		return ""
	}
	return host
}

type request struct {
	version     int
	destination string
	proxyAuth   string
	x224        []byte
}

func parseRequest(data []byte) (*request, error) {
	tag, outer, err := readTLV(data)
	if err != nil {
		return nil, err
	}
	if tag != 0x30 {
		return nil, fmt.Errorf("expected SEQUENCE, got 0x%x", tag)
	}
	req := &request{version: -1}
	for len(outer) > 0 {
		ctag, val, rest, err := readTLV3(outer)
		if err != nil {
			return nil, err
		}
		outer = rest
		switch ctag & 0x1f {
		case 0: // version INTEGER
			itag, ival, _, err := readTLV3(val)
			if err != nil || itag != 0x02 {
				return nil, errors.New("bad version field")
			}
			req.version = int(bytesToInt(ival))
		case 2: // destination UTF8String
			_, sval, _, err := readTLV3(val)
			if err != nil {
				return nil, err
			}
			req.destination = string(sval)
		case 3: // proxy_auth UTF8String
			_, sval, _, err := readTLV3(val)
			if err != nil {
				return nil, err
			}
			req.proxyAuth = string(sval)
		case 6: // x224_connection_pdu OCTET STRING
			_, oval, _, err := readTLV3(val)
			if err != nil {
				return nil, err
			}
			req.x224 = oval
		}
	}
	if req.version != rdcleanPathVersion {
		return nil, fmt.Errorf("unsupported RDCleanPath version %d", req.version)
	}
	if req.destination == "" {
		return nil, errors.New("missing destination")
	}
	if len(req.x224) == 0 {
		return nil, errors.New("missing x224 connection pdu")
	}
	return req, nil
}

func writeError(conn *websocket.Conn, code, httpStatus int) error {
	return conn.WriteMessage(websocket.BinaryMessage, buildError(code, httpStatus))
}

// ---------------------------------------------------------------- DER helpers

func derLength(n int) []byte {
	if n < 0x80 {
		return []byte{byte(n)}
	}
	var b []byte
	for v := n; v > 0; v >>= 8 {
		b = append([]byte{byte(v & 0xff)}, b...)
	}
	return append([]byte{0x80 | byte(len(b))}, b...)
}

func derWrap(tag byte, content []byte) []byte {
	out := make([]byte, 0, 1+len(derLength(len(content)))+len(content))
	out = append(out, tag)
	out = append(out, derLength(len(content))...)
	out = append(out, content...)
	return out
}

func derCtx(n byte, content []byte) []byte { return derWrap(0xa0+n, content) }

func derInteger(v int) []byte {
	if v == 0 {
		return derWrap(0x02, []byte{0})
	}
	var b []byte
	for x := v; x > 0; x >>= 8 {
		b = append([]byte{byte(x & 0xff)}, b...)
	}
	if b[0]&0x80 != 0 {
		b = append([]byte{0}, b...)
	}
	return derWrap(0x02, b)
}

func derUTF8(s string) []byte  { return derWrap(0x0c, []byte(s)) }
func derOctet(b []byte) []byte { return derWrap(0x04, b) }

func readTLV(data []byte) (byte, []byte, error) {
	tag, val, _, err := readTLV3(data)
	return tag, val, err
}

func readTLV3(data []byte) (tag byte, value []byte, rest []byte, err error) {
	if len(data) < 2 {
		return 0, nil, nil, errors.New("DER: truncated")
	}
	tag = data[0]
	l := int(data[1])
	off := 2
	if l&0x80 != 0 {
		n := l & 0x7f
		if n == 0 || n > 4 || len(data) < 2+n {
			return 0, nil, nil, errors.New("DER: bad length")
		}
		l = 0
		for i := 0; i < n; i++ {
			l = l<<8 | int(data[2+i])
		}
		off = 2 + n
	}
	if l < 0 || off+l > len(data) {
		return 0, nil, nil, errors.New("DER: length exceeds data")
	}
	return tag, data[off : off+l], data[off+l:], nil
}

func bytesToInt(b []byte) int {
	v := 0
	for _, x := range b {
		v = v<<8 | int(x)
	}
	return v
}

func buildResponse(serverAddr string, x224 []byte, certs [][]byte) []byte {
	var parts []byte
	parts = append(parts, derCtx(0, derInteger(rdcleanPathVersion))...)
	parts = append(parts, derCtx(6, derOctet(x224))...)
	var certSeq []byte
	for _, c := range certs {
		certSeq = append(certSeq, derOctet(c)...)
	}
	parts = append(parts, derCtx(7, derWrap(0x30, certSeq))...)
	parts = append(parts, derCtx(9, derUTF8(serverAddr))...)
	return derWrap(0x30, parts)
}

func buildError(code, httpStatus int) []byte {
	errSeq := derWrap(0x30, append(
		derCtx(0, derInteger(code)),
		derCtx(1, derInteger(httpStatus))...,
	))
	parts := append(derCtx(0, derInteger(rdcleanPathVersion)), derCtx(1, errSeq)...)
	return derWrap(0x30, parts)
}

//! The REST interface as a process: `maze-server` and `maze --rest`.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::process::{Child, Command, Stdio};

/// A server process, killed when dropped.
struct Running {
    child: Child,
    addr: SocketAddr,
}

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Starts `bin` and reads the port it reports in `Listening on http://<address>`.
fn start(bin: &str, args: &[&str]) -> Running {
    let mut child = Command::new(bin)
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("the server starts");
    let mut line = String::new();
    BufReader::new(child.stdout.take().unwrap())
        .read_line(&mut line)
        .unwrap();
    let listening: SocketAddr = line
        .trim()
        .strip_prefix("Listening on http://")
        .unwrap_or_else(|| panic!("unexpected first line {line:?}"))
        .parse()
        .unwrap();
    let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, listening.port()));
    Running { child, addr }
}

fn get(addr: SocketAddr, path: &str) -> (u16, String) {
    let mut stream = TcpStream::connect(addr).unwrap();
    write!(
        stream,
        "GET {path} HTTP/1.1\r\nHost: maze\r\nConnection: close\r\n\r\n"
    )
    .unwrap();
    let mut raw = String::new();
    stream.read_to_string(&mut raw).unwrap();
    let (head, body) = raw.split_once("\r\n\r\n").unwrap();
    let status = head.split(' ').nth(1).unwrap().parse().unwrap();
    (status, body.to_string())
}

#[test]
fn maze_server_answers_the_json_api() {
    let localhost = Ipv4Addr::LOCALHOST.to_string();
    let server = start(
        env!("CARGO_BIN_EXE_maze-server"),
        &["--bind", &localhost, "--port", "0", "-vv"],
    );

    let (status, body) = get(
        server.addr,
        "/api/maze?algorithm=sidewinder&width=4&height=3&seed=8",
    );
    assert_eq!(status, 200);
    let json: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(
        (json["algorithm"].as_str(), json["seed"].as_u64()),
        (Some("sidewinder"), Some(8))
    );
    assert_eq!(json["links"].as_array().unwrap().len(), 2 * (4 * 3 - 1));

    let (_, again) = get(
        server.addr,
        "/api/maze?algorithm=sidewinder&width=4&height=3&seed=8",
    );
    assert_eq!(again, body, "the same seed answers the same maze");
}

#[test]
fn maze_rest_serves_the_ascii_mazes_on_every_interface() {
    let server = start(env!("CARGO_BIN_EXE_maze"), &["--rest", "--rest-port", "0"]);
    let (status, body) = get(server.addr, "/?count=2&width=3&height=2");
    assert_eq!(status, 200);
    assert_eq!(body.lines().count(), 2 * (2 * 2 + 1 + 1));
}

#[test]
fn maze_server_reports_an_address_it_cannot_bind() {
    let taken = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = taken.local_addr().unwrap().port().to_string();
    let localhost = Ipv4Addr::LOCALHOST.to_string();

    let out = Command::new(env!("CARGO_BIN_EXE_maze-server"))
        .args(["--bind", &localhost, "--port", &port])
        .output()
        .unwrap();
    assert!(!out.status.success());
    assert!(String::from_utf8_lossy(&out.stderr).contains("Cannot listen on"));
}

#[test]
fn maze_rest_reports_a_port_it_cannot_bind() {
    let taken = TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0)).unwrap();
    let port = taken.local_addr().unwrap().port().to_string();

    let out = Command::new(env!("CARGO_BIN_EXE_maze"))
        .args(["--rest", "--rest-port", &port])
        .output()
        .unwrap();
    assert!(!out.status.success());
    assert!(String::from_utf8_lossy(&out.stderr).contains("Cannot run the REST interface"));
}

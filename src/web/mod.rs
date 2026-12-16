//! The REST interface: a small HTTP server (tiny_http) that generates mazes on request.
//!
//! | Method and path       | Answer                                                           |
//! |-----------------------|------------------------------------------------------------------|
//! | `GET /`               | `count` ASCII mazes as `text/plain`, each followed by a newline  |
//! | `GET /api/maze`       | one maze as JSON: `algorithm`, `seed`, `x`, `y` and `links`      |
//! | `GET /api/algorithms` | the algorithm names as JSON                                      |
//!
//! Query parameters: `width` and `height` (1 to [`MAX_DIMENSION`], default 5), `algorithm`
//! (default `aldous-broder`), `seed` (a `u64`, default random) and, for `/` only, `count`
//! (1 to [`MAX_COUNT`], default 1). A request may ask for at most [`MAX_CELLS`] cells in all.
//! `/` keeps its original leniency: a value that does not parse falls back to its default.
//! `/api/maze` refuses it with `400` and a JSON `{"error": ...}`.
//!
//! Every maze answer carries `x-maze-seed` (the seed used) and `x-time-sec` (generation time).
//! [`handle`] is the whole API as a function of method and URL; [`serve`] only moves requests
//! and answers between it and the socket.

use std::error::Error;
use std::net::SocketAddr;
use std::time::Instant;

use serde_json::{json, Value};
use tiny_http::{Header, Request, Response, Server};

use crate::generator::{rng_from_seed, Algorithm};
use crate::output;
use crate::types::cell::BaseCell;
use crate::types::grid::Grid;

/// The largest width or height a request may ask for.
pub const MAX_DIMENSION: usize = 1000;
/// The most mazes one request to `/` may ask for.
pub const MAX_COUNT: usize = 100;
/// The most cells (width x height x count) one request may ask for.
pub const MAX_CELLS: usize = 1_000_000;

const DEFAULT_SIZE: usize = 5;
const TEXT: &str = "text/plain; charset=utf-8";
const JSON: &str = "application/json";

/// An answer of the API, before it is written to the socket.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApiResponse {
    pub status: u16,
    pub content_type: &'static str,
    pub headers: Vec<(&'static str, String)>,
    pub body: String,
}

impl ApiResponse {
    fn json(status: u16, body: &Value) -> ApiResponse {
        ApiResponse {
            status,
            content_type: JSON,
            headers: Vec::new(),
            body: body.to_string(),
        }
    }

    fn error(status: u16, message: &str) -> ApiResponse {
        ApiResponse::json(status, &json!({ "error": message }))
    }

    /// The value of header `name`, if the answer has one.
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| *k == name)
            .map(|(_, v)| v.as_str())
    }
}

/// What a request asks for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct MazeRequest {
    width: usize,
    height: usize,
    count: usize,
    algorithm: Algorithm,
    seed: u64,
}

/// Splits a URL into its path and its `key=value` query pairs.
fn split_url(url: &str) -> (&str, Vec<(&str, &str)>) {
    let (path, query) = url.split_once('?').unwrap_or((url, ""));
    let pairs = query
        .split('&')
        .filter(|pair| !pair.is_empty())
        .map(|pair| pair.split_once('=').unwrap_or((pair, "")))
        .collect();
    (path, pairs)
}

/// The first value of `key` parsed, its default when absent, or when it does not parse and
/// `strict` is false.
fn param<V: std::str::FromStr>(
    query: &[(&str, &str)],
    key: &str,
    default: impl FnOnce() -> V,
    strict: bool,
) -> Result<V, String> {
    match query.iter().find(|(k, _)| *k == key) {
        None => Ok(default()),
        Some((_, raw)) => match raw.parse() {
            Ok(value) => Ok(value),
            Err(_) if !strict => Ok(default()),
            Err(_) => Err(format!("invalid {key}: {raw:?}")),
        },
    }
}

fn maze_request(query: &[(&str, &str)], strict: bool) -> Result<MazeRequest, String> {
    let request = MazeRequest {
        width: param(query, "width", || DEFAULT_SIZE, strict)?,
        height: param(query, "height", || DEFAULT_SIZE, strict)?,
        count: param(query, "count", || 1, strict)?,
        algorithm: param(query, "algorithm", || Algorithm::AldousBroder, strict)?,
        seed: param(query, "seed", rand::random, strict)?,
    };

    for (key, value, max) in [
        ("width", request.width, MAX_DIMENSION),
        ("height", request.height, MAX_DIMENSION),
        ("count", request.count, MAX_COUNT),
    ] {
        if !(1..=max).contains(&value) {
            return Err(format!("{key} must be from 1 to {max}, not {value}"));
        }
    }
    if request.width * request.height * request.count > MAX_CELLS {
        return Err(format!(
            "width x height x count must be at most {MAX_CELLS}"
        ));
    }

    Ok(request)
}

/// Generates the mazes of `request` and the headers every maze answer carries.
fn generate(request: &MazeRequest) -> (Vec<Grid<BaseCell>>, Vec<(&'static str, String)>) {
    let start = Instant::now();
    let mut rng = rng_from_seed(request.seed);
    let mazes = (0..request.count)
        .map(|_| {
            let mut grid = Grid::new(request.width, request.height);
            request.algorithm.generate(&mut grid, &mut rng);
            grid
        })
        .collect();
    let headers = vec![
        ("x-maze-seed", request.seed.to_string()),
        ("x-time-sec", start.elapsed().as_secs_f32().to_string()),
    ];
    (mazes, headers)
}

fn ascii_mazes(query: &[(&str, &str)]) -> ApiResponse {
    let request = match maze_request(query, false) {
        Ok(request) => request,
        Err(message) => return ApiResponse::error(400, &message),
    };
    let (mazes, headers) = generate(&request);
    ApiResponse {
        status: 200,
        content_type: TEXT,
        headers,
        body: mazes.iter().map(|grid| format!("{grid}\n")).collect(),
    }
}

fn json_maze(query: &[(&str, &str)]) -> ApiResponse {
    if query.iter().any(|(k, _)| *k == "count") {
        return ApiResponse::error(400, "count is not supported by /api/maze");
    }
    let request = match maze_request(query, true) {
        Ok(request) => request,
        Err(message) => return ApiResponse::error(400, &message),
    };
    let (mazes, headers) = generate(&request);
    let mut body = output::json::to_value(&mazes[0]);
    body["algorithm"] = json!(request.algorithm.name());
    body["seed"] = json!(request.seed);
    ApiResponse {
        headers,
        ..ApiResponse::json(200, &body)
    }
}

fn algorithms(_query: &[(&str, &str)]) -> ApiResponse {
    let names: Vec<&str> = Algorithm::ALL.iter().map(|a| a.name()).collect();
    ApiResponse::json(200, &json!({ "algorithms": names }))
}

/// The API: the answer to `method` on `url` (path and query).
pub fn handle(method: &str, url: &str) -> ApiResponse {
    let (path, query) = split_url(url);
    let answer: fn(&[(&str, &str)]) -> ApiResponse = match path {
        "/" => ascii_mazes,
        "/api/maze" => json_maze,
        "/api/algorithms" => algorithms,
        _ => return ApiResponse::error(404, &format!("no such path: {path}")),
    };

    if method != "GET" {
        let mut response = ApiResponse::error(405, &format!("{method} is not allowed"));
        response.headers.push(("allow", "GET".to_string()));
        return response;
    }

    answer(&query)
}

/// Writes the answer of [`handle`] to the request's socket.
fn respond(request: Request) {
    let answer = handle(request.method().as_str(), request.url());
    log::info!("{} {} {}", request.method(), request.url(), answer.status);

    let mut response = Response::from_string(answer.body)
        .with_status_code(answer.status)
        .with_header(
            Header::from_bytes("content-type", answer.content_type).expect("an ASCII header"),
        );
    for (name, value) in answer.headers {
        response.add_header(Header::from_bytes(name, value).expect("an ASCII header"));
    }

    if let Err(e) = request.respond(response) {
        log::warn!("cannot answer: {e}");
    }
}

/// Opens the listening socket.
pub fn bind(addr: SocketAddr) -> Result<Server, Box<dyn Error + Send + Sync>> {
    Server::http(addr)
}

/// Answers requests until the server is unblocked.
pub fn serve(server: &Server) {
    for request in server.incoming_requests() {
        respond(request);
    }
}

/// Binds `addr`, prints `Listening on http://<address>` on stdout and serves forever.
pub fn run(addr: SocketAddr) -> Result<(), Box<dyn Error + Send + Sync>> {
    let server = bind(addr)?;
    let local = server
        .server_addr()
        .to_ip()
        .ok_or("the server listens on no IP address")?;
    println!("Listening on http://{local}");
    log::info!("REST interface listening on {local}");
    serve(&server);
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::{Ipv4Addr, TcpStream};
    use std::sync::Arc;
    use std::thread;

    use super::*;
    use crate::generator::generate_maze;

    fn json_body(response: &ApiResponse) -> Value {
        assert_eq!(response.content_type, JSON);
        serde_json::from_str(&response.body).unwrap()
    }

    #[test]
    fn root_answers_ascii_mazes_with_timing_and_seed() {
        let response = handle("GET", "/?count=3&width=4&height=2&seed=9");
        assert_eq!((response.status, response.content_type), (200, TEXT));

        let maze = generate_maze(Algorithm::AldousBroder, 4, 2, 9).to_string();
        assert!(response.body.starts_with(&format!("{maze}\n")));
        assert_eq!(response.body.lines().count(), 3 * (2 * 2 + 1 + 1));
        assert_eq!(response.header("x-maze-seed"), Some("9"));
        assert!(response
            .header("x-time-sec")
            .unwrap()
            .parse::<f32>()
            .is_ok());
        assert_eq!(response.header("x-missing"), None);

        let again = handle("GET", "/?count=3&width=4&height=2&seed=9");
        assert_eq!(
            again.body, response.body,
            "the same seed answers the same mazes"
        );
    }

    #[test]
    fn root_keeps_defaults_for_values_that_do_not_parse() {
        let response = handle("GET", "/?width=wide&height=&count=many&algorithm=maze&flag");
        assert_eq!(response.status, 200);
        assert_eq!(response.body.lines().count(), 2 * 5 + 1 + 1);

        let plain = handle("GET", "/");
        assert_eq!(plain.body.lines().next(), Some("+---+---+---+---+---+"));
    }

    #[test]
    fn root_takes_an_algorithm() {
        let response = handle("GET", "/?algorithm=binary&width=3&height=3&seed=42");
        let maze = generate_maze(Algorithm::Binary, 3, 3, 42).to_string();
        assert_eq!(response.body, format!("{maze}\n"));
    }

    #[test]
    fn api_maze_answers_json_with_algorithm_and_seed() {
        let response = handle("GET", "/api/maze?algorithm=wilson&width=6&height=4&seed=1");
        assert_eq!(response.status, 200);
        assert_eq!(response.header("x-maze-seed"), Some("1"));

        let body = json_body(&response);
        assert_eq!(body["algorithm"], "wilson");
        assert_eq!(body["seed"], 1);
        assert_eq!((body["x"].as_u64(), body["y"].as_u64()), (Some(6), Some(4)));

        let mut expected = output::json::to_value(&generate_maze(Algorithm::Wilson, 6, 4, 1));
        expected["algorithm"] = json!("wilson");
        expected["seed"] = json!(1);
        assert_eq!(body, expected);
    }

    #[test]
    fn api_maze_without_seed_reports_the_seed_it_drew() {
        let response = handle("GET", "/api/maze");
        let body = json_body(&response);
        let seed = body["seed"].as_u64().unwrap();
        assert_eq!(
            response.header("x-maze-seed"),
            Some(seed.to_string().as_str())
        );
        let replay = handle("GET", &format!("/api/maze?seed={seed}"));
        assert_eq!(replay.body, response.body);
    }

    #[test]
    fn api_maze_refuses_invalid_parameters() {
        for (url, message) in [
            ("/api/maze?width=x", "invalid width: \"x\""),
            ("/api/maze?seed=-1", "invalid seed: \"-1\""),
            ("/api/maze?algorithm=maze", "invalid algorithm: \"maze\""),
            ("/api/maze?height=0", "height must be from 1 to 1000, not 0"),
            (
                "/api/maze?width=1001",
                "width must be from 1 to 1000, not 1001",
            ),
            ("/api/maze?count=2", "count is not supported by /api/maze"),
        ] {
            let response = handle("GET", url);
            assert_eq!(response.status, 400, "{url}");
            assert_eq!(json_body(&response)["error"], message, "{url}");
        }
    }

    #[test]
    fn root_refuses_sizes_out_of_range() {
        for (url, message) in [
            ("/?width=0", "width must be from 1 to 1000, not 0"),
            ("/?count=101", "count must be from 1 to 100, not 101"),
            (
                "/?width=1000&height=1000&count=2",
                "width x height x count must be at most 1000000",
            ),
        ] {
            let response = handle("GET", url);
            assert_eq!(response.status, 400, "{url}");
            assert_eq!(json_body(&response)["error"], message, "{url}");
        }
    }

    #[test]
    fn lists_the_algorithms() {
        let body = json_body(&handle("GET", "/api/algorithms"));
        assert_eq!(
            body,
            json!({ "algorithms": ["aldous-broder", "binary", "sidewinder", "wilson"] })
        );
    }

    #[test]
    fn answers_unknown_paths_and_methods_with_errors() {
        let missing = handle("GET", "/nowhere?width=3");
        assert_eq!(missing.status, 404);
        assert_eq!(json_body(&missing)["error"], "no such path: /nowhere");

        let posted = handle("POST", "/api/maze");
        assert_eq!(posted.status, 405);
        assert_eq!(posted.header("allow"), Some("GET"));
        assert_eq!(json_body(&posted)["error"], "POST is not allowed");
    }

    /// GETs `path` over HTTP/1.1 and returns the status, the raw headers and the body.
    fn http_get(addr: SocketAddr, path: &str) -> (u16, String, String) {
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
        (status, head.to_lowercase(), body.to_string())
    }

    #[test]
    fn serves_the_api_over_http() {
        let server = Arc::new(bind(SocketAddr::from((Ipv4Addr::LOCALHOST, 0))).unwrap());
        let addr = server.server_addr().to_ip().unwrap();
        let serving = {
            let server = Arc::clone(&server);
            thread::spawn(move || serve(&server))
        };

        let (status, head, body) = http_get(addr, "/api/maze?width=3&height=3&seed=42");
        assert_eq!(status, 200);
        assert!(head.contains("content-type: application/json"), "{head}");
        assert!(head.contains("x-maze-seed: 42"), "{head}");
        assert_eq!(
            body,
            handle("GET", "/api/maze?width=3&height=3&seed=42").body
        );

        let (status, head, body) = http_get(addr, "/?width=2&height=2&seed=3");
        assert_eq!(status, 200);
        assert!(head.contains("content-type: text/plain"), "{head}");
        assert!(head.contains("x-time-sec: "), "{head}");
        assert_eq!(body, handle("GET", "/?width=2&height=2&seed=3").body);

        let (status, _, _) = http_get(addr, "/missing");
        assert_eq!(status, 404);

        server.unblock();
        serving.join().unwrap();
    }

    #[test]
    fn run_reports_a_port_it_cannot_bind() {
        let taken = bind(SocketAddr::from((Ipv4Addr::LOCALHOST, 0))).unwrap();
        let addr = taken.server_addr().to_ip().unwrap();
        assert!(run(addr).is_err());
    }
}

use std::net::{Ipv4Addr, SocketAddr};
use std::time::Instant;

use tiny_http::{Header, Response, Server};

use crate::generator::{rng_from_seed, Algorithm};
use crate::types::cell::BaseCell;
use crate::types::grid::Grid;

fn query_value<V: std::str::FromStr>(url: &str, key: &str) -> Option<V> {
    let (_, query) = url.split_once('?')?;
    query
        .split('&')
        .filter_map(|pair| pair.split_once('='))
        .find(|(k, _)| *k == key)
        .and_then(|(_, v)| v.parse().ok())
}

pub fn start_web(port: u16) {
    let server = match Server::http(SocketAddr::from((Ipv4Addr::UNSPECIFIED, port))) {
        Ok(server) => server,
        Err(e) => {
            println!("{:?}", e);
            return;
        }
    };
    println!("Starting REST Interface on port {}.", port);

    for request in server.incoming_requests() {
        let url = request.url().to_string();
        let count = query_value(&url, "count").unwrap_or(1);
        let height = query_value(&url, "height").unwrap_or(5);
        let width = query_value(&url, "width").unwrap_or(5);
        let seed = query_value(&url, "seed").unwrap_or_else(rand::random);
        let mut rng = rng_from_seed(seed);

        let start = Instant::now();
        let mut res = String::new();
        for _ in 0..count {
            let mut grid: Grid<BaseCell> = Grid::new(width, height);
            Algorithm::AldousBroder.generate(&mut grid, &mut rng);
            res += &grid.to_string();
            res += "\n";
        }
        let elapsed = start.elapsed().as_secs_f32().to_string();

        let header = Header::from_bytes("x-time-sec", elapsed).expect("a valid header");
        let _ = request.respond(Response::from_string(res).with_header(header));
    }
}

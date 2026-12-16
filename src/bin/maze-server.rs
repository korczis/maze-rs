//! The REST interface on its own: `maze-server [--bind <address>] [--port <port>]`.

use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::process::exit;

use clap::{ArgAction, Parser};

use maze::{logger, web};

/// Maze Generator REST server
#[derive(Parser, Debug)]
#[command(name = "maze-server", version, author)]
struct Args {
    /// Address to listen on [default: all interfaces]
    #[arg(short, long)]
    bind: Option<IpAddr>,

    /// Port to listen on; 0 picks a free one
    #[arg(short, long, default_value_t = 5000)]
    port: u16,

    /// Verbose mode (-v warn, -vv info, -vvv debug)
    #[arg(short, long, action = ArgAction::Count)]
    verbose: u8,
}

fn main() {
    let args = Args::parse();
    logger::init(args.verbose);

    let ip = args.bind.unwrap_or(IpAddr::V4(Ipv4Addr::UNSPECIFIED));
    let addr = SocketAddr::new(ip, args.port);
    if let Err(e) = web::run(addr) {
        eprintln!("Cannot listen on {addr}: {e}");
        exit(1);
    }
}

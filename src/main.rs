use std::net::{Ipv4Addr, SocketAddr};
use std::process::exit;

use clap::{ArgAction, Parser, ValueEnum};

use maze::distance;
use maze::generator::{rng_from_seed, Algorithm};
use maze::logger;
use maze::types::cell::BaseCell;
use maze::types::grid::Grid;
use maze::web;

const MAX_DIMENSION: usize = 10_000;

#[derive(Clone, Copy, Debug, ValueEnum)]
enum Format {
    Ascii,
    Json,
    Png,
}

/// Maze Generator
#[derive(Parser, Debug)]
#[command(name = "maze", version, author)]
struct Args {
    /// Algorithm to use
    #[arg(short, long, value_enum, default_value_t = Algorithm::AldousBroder)]
    algorithm: Algorithm,

    /// Size of Cell
    #[arg(short, long, default_value_t = 80)]
    cell_size: u32,

    /// Color of Cell
    #[arg(long, default_value = "#fff", value_parser = parse_color)]
    color_cell: [u8; 3],

    /// Color of Wall
    #[arg(long, default_value = "#000", value_parser = parse_color)]
    color_wall: [u8; 3],

    /// Size of Wall
    #[arg(short, long, default_value_t = 20)]
    wall_size: u32,

    /// Output format to use
    #[arg(short, long, value_enum, default_value_t = Format::Ascii)]
    format: Format,

    /// Height of Maze
    #[arg(short = 'y', long, default_value_t = 5, value_parser = parse_dimension)]
    height: usize,

    /// Width of Maze
    #[arg(short = 'x', long, default_value_t = 5, value_parser = parse_dimension)]
    width: usize,

    /// Seed of the random generator: the same seed, algorithm and size give the same maze
    /// [default: random]
    #[arg(long)]
    seed: Option<u64>,

    /// Verbose mode (-v warn, -vv info, -vvv debug)
    #[arg(short, long, action = ArgAction::Count)]
    verbose: u8,

    /// Run the REST server (the same as the maze-server binary, on all interfaces)
    #[arg(short, long)]
    rest: bool,

    /// Show solution
    #[arg(short, long)]
    solution: bool,

    /// REST Port
    #[arg(short = 'p', long, default_value_t = 5000)]
    rest_port: u16,
}

fn parse_color(s: &str) -> Result<[u8; 3], String> {
    let [r, g, b, _] = csscolorparser::parse(s)
        .map_err(|e| e.to_string())?
        .to_rgba8();
    Ok([r, g, b])
}

fn parse_dimension(s: &str) -> Result<usize, String> {
    match s.parse::<usize>() {
        Ok(n) if (1..=MAX_DIMENSION).contains(&n) => Ok(n),
        _ => Err(format!("expected a whole number from 1 to {MAX_DIMENSION}")),
    }
}

fn main() {
    let args = Args::parse();

    logger::init(args.verbose);

    if args.rest {
        // The same server as the maze-server binary, on all interfaces.
        let addr = SocketAddr::from((Ipv4Addr::UNSPECIFIED, args.rest_port));
        if let Err(e) = web::run(addr) {
            eprintln!(
                "Cannot run the REST interface on port {}: {e}",
                args.rest_port
            );
            exit(1);
        }
        return;
    }

    let seed = args.seed.unwrap_or_else(rand::random);
    let mut grid: Grid<BaseCell> = Grid::new(args.width, args.height);
    log::info!(
        "Generating maze using the {} algorithm, seed {}",
        args.algorithm.name(),
        seed
    );
    args.algorithm.generate(&mut grid, &mut rng_from_seed(seed));

    match args.format {
        Format::Ascii => grid.print_ascii(),
        Format::Json => grid.print_json(),
        Format::Png => {
            let output_filename = "output.png";
            if let Err(e) = grid.to_png(
                args.cell_size,
                args.wall_size,
                &args.color_cell,
                &args.color_wall,
                output_filename,
            ) {
                eprintln!("Cannot write {output_filename}: {e}");
                exit(1);
            }
        }
    }

    if args.solution {
        let (end_x, end_y) = (grid.x() - 1, grid.y() - 1);

        println!("Solution");
        let distances = distance::dijkstra::calculate(&grid, (0, 0), (end_x, end_y));
        distances.print_ascii();
        let len = distances[end_x][end_y]
            .distance()
            .expect("a perfect maze reaches every cell");
        log::info!("Shortest path is {} steps long.", len);

        println!("Solution (Reversed)");
        let distances = distance::dijkstra::calculate(&grid, (end_x, end_y), (0, 0));
        distances.print_ascii();
        log::info!("Shortest path is {} steps long.", len);
    }
}

//! Maze generator algorithms. Every algorithm carves a perfect maze: a spanning tree of the
//! grid, where every cell is reachable from every other by exactly one path.
//!
//! Every algorithm draws its randomness from the RNG it is given, so the same seed, algorithm
//! and size always carve the same maze ([`generate_maze`]).

pub mod aldous_broder;
pub mod binary;
pub mod sidewinder;
pub mod wilson;

use rand::{Rng, SeedableRng};

use crate::types::cell::{BaseCell, Cell};
use crate::types::grid::Grid;

/// The seeded RNG behind every maze: ChaCha8, whose output for a seed is the same on every
/// platform.
pub type MazeRng = rand::rngs::ChaCha8Rng;

/// The RNG for `seed`.
pub fn rng_from_seed(seed: u64) -> MazeRng {
    MazeRng::seed_from_u64(seed)
}

/// Carves a `width` x `height` maze with `algorithm` from `seed`. Both sides must be at least 1.
pub fn generate_maze(
    algorithm: Algorithm,
    width: usize,
    height: usize,
    seed: u64,
) -> Grid<BaseCell> {
    let mut grid = Grid::new(width, height);
    algorithm.generate(&mut grid, &mut rng_from_seed(seed));
    grid
}

/// The generator algorithms, by their command-line names.
#[derive(Clone, Copy, Debug, PartialEq, Eq, clap::ValueEnum)]
pub enum Algorithm {
    AldousBroder,
    Binary,
    Sidewinder,
    Wilson,
}

impl Algorithm {
    /// Every algorithm, in command-line order.
    pub const ALL: [Algorithm; 4] = [
        Algorithm::AldousBroder,
        Algorithm::Binary,
        Algorithm::Sidewinder,
        Algorithm::Wilson,
    ];

    /// The command-line and API name, e.g. `aldous-broder`.
    pub fn name(self) -> &'static str {
        match self {
            Algorithm::AldousBroder => "aldous-broder",
            Algorithm::Binary => "binary",
            Algorithm::Sidewinder => "sidewinder",
            Algorithm::Wilson => "wilson",
        }
    }

    /// Carves a maze into `grid`, which must hold at least one cell, drawing from `rng`.
    pub fn generate<T, R>(self, grid: &mut Grid<T>, rng: &mut R)
    where
        T: Cell + Clone,
        R: Rng + ?Sized,
    {
        match self {
            Algorithm::AldousBroder => grid.generate_aldous_broder(rng),
            Algorithm::Binary => grid.generate_binary(rng),
            Algorithm::Sidewinder => grid.generate_sidewinder(rng),
            Algorithm::Wilson => grid.generate_wilson(rng),
        }
    }
}

impl std::str::FromStr for Algorithm {
    type Err = String;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        Algorithm::ALL
            .into_iter()
            .find(|a| a.name() == s)
            .ok_or_else(|| format!("unknown algorithm {s:?}"))
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use std::collections::BTreeSet;

    use super::*;

    /// Asserts that `grid` is a perfect maze: links are symmetric, join adjacent cells only,
    /// number cells - 1, and reach every cell from (0, 0).
    pub(crate) fn assert_perfect<T: Cell + Clone>(grid: &Grid<T>) {
        let mut edges = 0;
        for (&(x1, y1), set) in &grid.links {
            for &(x2, y2) in set {
                assert_eq!(
                    x1.abs_diff(x2) + y1.abs_diff(y2),
                    1,
                    "link joins adjacent cells"
                );
                assert!(grid.is_linked_indices(x2, y2, x1, y1), "link is symmetric");
                edges += 1;
            }
        }
        assert_eq!(
            edges / 2,
            grid.size() - 1,
            "a spanning tree has cells - 1 links"
        );

        let mut seen = BTreeSet::from([(0, 0)]);
        let mut stack = vec![(0, 0)];
        while let Some((x, y)) = stack.pop() {
            for n in grid.neighbors_linked_indices(x, y) {
                if seen.insert((n.x(), n.y())) {
                    stack.push((n.x(), n.y()));
                }
            }
        }
        assert_eq!(seen.len(), grid.size(), "every cell is reachable");
    }

    #[test]
    fn every_algorithm_carves_a_perfect_maze_of_every_shape() {
        for algorithm in Algorithm::ALL {
            for seed in 0..5 {
                for (x, y) in [(1, 1), (1, 7), (7, 1), (2, 2), (5, 5), (12, 9)] {
                    assert_perfect(&generate_maze(algorithm, x, y, seed));
                }
            }
        }
    }

    #[test]
    fn the_same_seed_carves_the_same_maze() {
        for algorithm in Algorithm::ALL {
            let first = generate_maze(algorithm, 9, 7, 42);
            let second = generate_maze(algorithm, 9, 7, 42);
            assert_eq!(first.to_json(), second.to_json(), "{}", algorithm.name());
            assert_eq!(
                first.to_string(),
                second.to_string(),
                "{}",
                algorithm.name()
            );
        }
    }

    #[test]
    fn another_seed_carves_another_maze() {
        for algorithm in Algorithm::ALL {
            let first = generate_maze(algorithm, 9, 7, 42);
            let other = generate_maze(algorithm, 9, 7, 43);
            assert_ne!(first.to_json(), other.to_json(), "{}", algorithm.name());
        }
    }

    #[test]
    fn a_seed_carves_the_same_maze_on_every_platform() {
        // Recorded once; ChaCha8 and rand's sampling of a u64 seed are platform independent.
        assert_eq!(
            generate_maze(Algorithm::Binary, 3, 3, 42).to_string(),
            GOLDEN_BINARY_3X3_SEED_42
        );
    }

    const GOLDEN_BINARY_3X3_SEED_42: &str = "\
+---+---+---+
|       |   |
+---+   +   +
|   |   |   |
+   +   +   +
|           |
+---+---+---+
";

    #[test]
    fn names_round_trip() {
        for algorithm in Algorithm::ALL {
            assert_eq!(algorithm.name().parse::<Algorithm>(), Ok(algorithm));
        }
        assert_eq!(
            "maze".parse::<Algorithm>(),
            Err("unknown algorithm \"maze\"".to_string())
        );
    }
}

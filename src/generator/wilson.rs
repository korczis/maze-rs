//! Wilson's algorithm: loop-erased random walks from unvisited cells until they hit the maze.
//!
//! The walk records the last exit from every cell it passes; following those exits from the
//! start of the walk yields the walk with its loops erased. Walks start from the cells in one
//! shuffled order, skipping cells already in the maze: any order of starts carves a uniform
//! spanning tree, and one pass keeps the choice of starts linear in the number of cells.

use rand::seq::{IndexedRandom, SliceRandom};
use rand::Rng;

use crate::types::cell::Cell;
use crate::types::grid::{Coord, Grid};

pub fn generate<T, R>(grid: &mut Grid<T>, rng: &mut R)
where
    T: Cell + Clone,
    R: Rng + ?Sized,
{
    let mut in_maze = vec![vec![false; grid.y()]; grid.x()];
    let mut exit: Vec<Vec<Coord>> = vec![vec![(0, 0); grid.y()]; grid.x()];
    let mut order: Vec<Coord> = (0..grid.x())
        .flat_map(|x| (0..grid.y()).map(move |y| (x, y)))
        .collect();
    order.shuffle(rng);

    let (fx, fy) = order[0];
    in_maze[fx][fy] = true;

    for &start in &order[1..] {
        let mut current = start;
        while !in_maze[current.0][current.1] {
            let neighbors = grid.neighbors_indices(current.0, current.1);
            let next = neighbors
                .choose(rng)
                .expect("a grid of more than one cell gives every cell a neighbour");
            exit[current.0][current.1] = (next.x(), next.y());
            current = (next.x(), next.y());
        }

        let mut cell = start;
        while !in_maze[cell.0][cell.1] {
            let next = exit[cell.0][cell.1];
            grid.link_indices(cell.0, cell.1, next.0, next.1);
            in_maze[cell.0][cell.1] = true;
            cell = next;
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::generator::tests::assert_perfect;
    use crate::types::cell::BaseCell;
    use crate::types::grid::Grid;

    #[test]
    fn carves_a_perfect_maze() {
        let mut grid: Grid<BaseCell> = Grid::new(10, 8);
        super::generate(&mut grid, &mut crate::generator::rng_from_seed(7));
        assert_perfect(&grid);
    }
}

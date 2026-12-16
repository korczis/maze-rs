//! Aldous-Broder: a random walk that links each cell the first time it is entered.

use rand::seq::IndexedRandom;

use crate::types::cell::Cell;
use crate::types::grid::Grid;

pub fn generate<T>(grid: &mut Grid<T>)
where
    T: Cell + Clone,
{
    let mut rng = rand::rng();
    let mut cell = grid.random_cell();
    let mut unvisited = grid.size() - 1;

    while unvisited > 0 {
        let neighbors = grid.neighbors(&cell);
        let neighbor = neighbors
            .choose(&mut rng)
            .expect("a grid of more than one cell gives every cell a neighbour")
            .clone();

        if !grid.links.contains_key(&(neighbor.x(), neighbor.y())) {
            grid.link(&cell, &neighbor);
            unvisited -= 1;
        }

        cell = neighbor;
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
        super::generate(&mut grid);
        assert_perfect(&grid);
    }
}

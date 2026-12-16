use nu_ansi_term::{Color, Style};

use crate::types::cell::Cell;
use crate::types::grid::{Coord, Grid};

const EMPTY_CELL: &str = "   ";

static ASCII_LOWER: [char; 62] = [
    '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i',
    'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z', 'A', 'B',
    'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U',
    'V', 'W', 'X', 'Y', 'Z',
];

#[derive(Debug, Clone, Copy)]
pub struct DistanceCell {
    x: usize,
    y: usize,
    distance: Option<usize>,
    is_path: bool,
}

impl Cell for DistanceCell {
    fn new(x: usize, y: usize) -> DistanceCell {
        DistanceCell {
            x,
            y,
            distance: None,
            is_path: false,
        }
    }

    fn to_string(&self) -> String {
        match self.distance {
            Some(d) if self.is_path => Style::new()
                .on(Color::Green)
                .fg(Color::Black)
                .paint(format!(" {} ", ASCII_LOWER[d % 62]))
                .to_string(),
            _ => EMPTY_CELL.to_string(),
        }
    }

    fn x(&self) -> usize {
        self.x
    }

    fn y(&self) -> usize {
        self.y
    }
}

impl DistanceCell {
    pub fn distance(&self) -> Option<usize> {
        self.distance
    }

    pub fn is_path(&self) -> bool {
        self.is_path
    }
}

/// Distances from `begin` to every reachable cell, with the shortest path from `begin` to `end`
/// marked.
pub fn calculate<T>(grid: &Grid<T>, begin: Coord, end: Coord) -> Grid<DistanceCell>
where
    T: Cell + Clone + Copy,
{
    let mut distance_grid: Grid<DistanceCell> = Grid::new(grid.x(), grid.y());
    distance_grid.links = grid.links.clone();

    distance_grid[begin.0][begin.1].distance = Some(0);
    let mut frontier = vec![distance_grid[begin.0][begin.1]];

    while !frontier.is_empty() {
        let mut new_frontier = Vec::new();

        for f in frontier {
            let f_distance = f.distance.expect("a frontier cell has a distance");

            for neighbor in grid.neighbors_linked_indices(f.x(), f.y()) {
                let n = &mut distance_grid[neighbor.x()][neighbor.y()];
                if n.distance.is_none() {
                    n.distance = Some(f_distance + 1);
                    new_frontier.push(*n);
                }
            }
        }

        frontier = new_frontier;
    }

    distance_grid[end.0][end.1].is_path = true;
    let mut current = Some(distance_grid[end.0][end.1]);

    while let Some(c) = current {
        current = distance_grid
            .neighbors_linked_indices(c.x(), c.y())
            .into_iter()
            .find(|n| matches!((n.distance, c.distance), (Some(a), Some(b)) if a < b));

        if let Some(n) = current {
            distance_grid[n.x()][n.y()].is_path = true;
        }
    }

    distance_grid
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::cell::BaseCell;

    #[test]
    fn measures_distances_and_marks_the_shortest_path() {
        // (0,0) - (1,0)
        //           |
        // (0,1) - (1,1)
        let mut grid: Grid<BaseCell> = Grid::new(2, 2);
        grid.link_indices(0, 0, 1, 0);
        grid.link_indices(1, 0, 1, 1);
        grid.link_indices(1, 1, 0, 1);

        let distances = calculate(&grid, (0, 0), (0, 1));
        assert_eq!(distances[0][0].distance(), Some(0));
        assert_eq!(distances[1][0].distance(), Some(1));
        assert_eq!(distances[1][1].distance(), Some(2));
        assert_eq!(distances[0][1].distance(), Some(3));
        assert!((0..2).all(|x| (0..2).all(|y| distances[x][y].is_path())));

        let ascii = distances.to_string();
        assert!(
            ascii.contains(" 3 "),
            "the path shows each step's distance: {ascii}"
        );
    }

    #[test]
    fn leaves_cells_off_the_path_and_unreachable_cells_empty() {
        let mut grid: Grid<BaseCell> = Grid::new(3, 1);
        grid.link_indices(0, 0, 1, 0);

        let distances = calculate(&grid, (0, 0), (0, 0));
        assert!(distances[0][0].is_path() && !distances[1][0].is_path());
        assert_eq!(distances[2][0].distance(), None);
        assert_eq!(Cell::to_string(&distances[1][0]), "   ");
        assert_eq!(Cell::to_string(&distances[2][0]), "   ");
    }
}

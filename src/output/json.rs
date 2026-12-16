use serde_json::{json, Value};

use crate::types::cell::Cell;
use crate::types::grid::Grid;

/// The maze as a JSON value: `{"links": [[[x1, y1], [x2, y2]], ...], "x": width, "y": height}`.
/// Every passage appears once in each direction, in coordinate order.
pub fn to_value<T>(grid: &Grid<T>) -> Value
where
    T: Cell + Clone,
{
    let links: Vec<[[usize; 2]; 2]> = grid
        .links
        .iter()
        .flat_map(|(&(x1, y1), set)| set.iter().map(move |&(x2, y2)| [[x1, y1], [x2, y2]]))
        .collect();

    json!({
        "x": grid.x(),
        "y": grid.y(),
        "links": links,
    })
}

pub fn format<T>(grid: &Grid<T>) -> String
where
    T: Cell + Clone,
{
    to_value(grid).to_string()
}

#[cfg(test)]
mod tests {
    use crate::types::cell::BaseCell;
    use crate::types::grid::Grid;

    #[test]
    fn lists_every_link_in_both_directions() {
        let mut grid: Grid<BaseCell> = Grid::new(2, 1);
        grid.link_indices(0, 0, 1, 0);
        assert_eq!(
            super::format(&grid),
            r#"{"links":[[[0,0],[1,0]],[[1,0],[0,0]]],"x":2,"y":1}"#
        );
        assert_eq!(grid.to_json(), super::format(&grid));
    }
}

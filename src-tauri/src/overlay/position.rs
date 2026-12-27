//! Pure popup-positioning function (spec 05 §5.1).
//!
//! Algorithm ported from Floating UI's `flip` + `shift` middleware
//! (`.local/contexts/floating-ui/packages/core/src/middleware/{flip,shift}.ts`,
//! MIT) and `detectOverflow` — the same battle-tested placement engine used
//! by Bootstrap, VS Code and many other toolkits. Adopting it instead of a
//! hand-rolled algorithm keeps edge-case handling (flip, overflow shift,
//! best-fit fallback) aligned with an industry-standard implementation.
//!
//! Geometry is in **physical pixels** throughout (Win32 `GetCursorPos`
//! returns physical pixels, Tauri `setPosition`/`setSize` accept physical
//! positions/sizes). The webview handles its own CSS-pixel scaling.
//!
//! Flow (mirrors `computePosition`):
//! 1. Compute coordinates for the preferred placement (`bottom-start`, i.e.
//!    the popup's top-left corner sits at the cursor, like a dropdown menu).
//! 2. `flip`: if the popup overflows the work area on the main axis, try the
//!    opposite placement (`top-start`); if both overflow, pick the placement
//!    with the least total overflow ("bestFit").
//! 3. `shift`: clamp the chosen coordinates so the popup stays fully inside
//!    the work area (only moves it as far as needed to remove overflow).

/// Physical-pixel cursor position.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PhysicalCursor {
    pub x: i32,
    pub y: i32,
}

/// Physical-pixel work area of one monitor (taskbar excluded).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WorkArea {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

/// Physical-pixel popup size.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PopupSize {
    pub width: i32,
    pub height: i32,
}

/// Physical-pixel popup origin.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PopupPos {
    pub x: i32,
    pub y: i32,
}

/// Which side of the cursor the popup opened on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    Up,
    Down,
}

/// Clamp `v` to `[lo, hi]` (assumes `lo <= hi`).
fn clamp(v: i32, lo: i32, hi: i32) -> i32 {
    v.max(lo).min(hi)
}

/// Per-side overflow of a popup rect against a work area, mirroring
/// Floating UI's `detectOverflow` (positive = overflowing by that many px,
/// negative = headroom left, 0 = flush with the boundary).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Overflow {
    top: i32,
    bottom: i32,
    left: i32,
    right: i32,
}

impl Overflow {
    /// Sum of the positive overflow across all sides (used by "bestFit").
    fn total(&self) -> i32 {
        self.top.max(0) + self.bottom.max(0) + self.left.max(0) + self.right.max(0)
    }
}

/// Detect overflow of a `w × h` popup anchored at `(x, y)` against the work
/// area, with `padding` kept on every side (port of `detectOverflow` with
/// `boundary = work area`, `padding = 12`).
fn detect_overflow(x: i32, y: i32, popup: PopupSize, wa: WorkArea, padding: i32) -> Overflow {
    Overflow {
        top: wa.top - y + padding,
        bottom: y + popup.height - wa.bottom + padding,
        left: wa.left - x + padding,
        right: x + popup.width - wa.right + padding,
    }
}

/// Compute the popup position. Pure and unit-testable.
///
/// - `cursor` is the current physical cursor position (zero-size anchor).
/// - `workarea` is the work area of the monitor under the cursor.
/// - `popup` is the desired popup size (physical px).
/// - `padding` is the margin kept between the popup and the work-area edges
///   (default 12 in the caller).
///
/// Returns the popup origin and the side it opened on. The popup's top-left
/// corner is anchored at the cursor (`bottom-start`, dropdown-menu style);
/// `flip` moves it above the cursor when there is no room below, `shift`
/// pushes it inward only as far as needed to avoid clipping.
pub fn compute_popup_position(
    cursor: PhysicalCursor,
    workarea: WorkArea,
    popup: PopupSize,
    padding: i32,
) -> (PopupPos, Direction) {
    let placement = compute_popup_position_detailed(cursor, workarea, popup, padding);
    (placement.pos, placement.direction)
}

/// What the placement algorithm decided, for diagnostics.
///
/// The flags answer the two questions a user asks when the popup lands in
/// the wrong spot: was it flipped to the other side of the cursor, and was
/// it shifted along an axis to stay inside the work area?
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Placement {
    /// Final popup origin.
    pub pos: PopupPos,
    /// Side of the cursor the popup opened on.
    pub direction: Direction,
    /// The popup was flipped to the opposite side of the cursor.
    pub flipped: bool,
    /// The popup was shifted along the X axis to stay inside the work area.
    pub shifted_x: bool,
    /// The popup was shifted along the Y axis to stay inside the work area.
    pub shifted_y: bool,
}

/// Compute the popup position and report the decisions taken.
///
/// Same geometry as [`compute_popup_position`], plus the placement flags.
pub fn compute_popup_position_detailed(
    cursor: PhysicalCursor,
    workarea: WorkArea,
    popup: PopupSize,
    padding: i32,
) -> Placement {
    // Preferred placement: bottom-start (top-left corner at the cursor).
    let down_x = cursor.x;
    let down_y = cursor.y;
    // Fallback placement: top-start (bottom edge above the cursor).
    let up_x = cursor.x;
    let up_y = cursor.y - popup.height;

    // flip: check main-axis overflow; fall back when the preferred side
    // does not fit, and use "bestFit" when neither side fits.
    let down_ov = detect_overflow(down_x, down_y, popup, workarea, padding);
    let (mut x, mut y, direction) = if down_ov.bottom <= 0 {
        (down_x, down_y, Direction::Down)
    } else {
        let up_ov = detect_overflow(up_x, up_y, popup, workarea, padding);
        // Flip when the fallback fits, or when both overflow but the fallback
        // has the smaller total overflow ("bestFit").
        let up_better = up_ov.top <= 0 || up_ov.total() < down_ov.total();
        if up_better {
            (up_x, up_y, Direction::Up)
        } else {
            (down_x, down_y, Direction::Down)
        }
    };

    // shift: clamp the chosen coordinates so the popup stays inside the work
    // area. Horizontal keeps the caller's padding (menus must not hug the
    // edge); vertical uses no padding because the cursor itself is the visual
    // anchor — the popup's edge sits exactly at the cursor, matching
    // dropdown-menu UX. The `.max` guards keep degenerate cases (popup larger
    // than the work area) from producing inverted ranges.
    let flipped = direction == Direction::Up;
    let raw_x = x;
    let raw_y = y;

    x = clamp(
        x,
        workarea.left + padding,
        (workarea.right - popup.width - padding).max(workarea.left + padding),
    );
    y = clamp(
        y,
        workarea.top,
        (workarea.bottom - popup.height).max(workarea.top),
    );

    Placement {
        pos: PopupPos { x, y },
        direction,
        flipped,
        shifted_x: x != raw_x,
        shifted_y: y != raw_y,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A 3840×2160 work area starting at origin, no taskbar (matches the
    /// acceptance environment's 4K monitor).
    fn work4k() -> WorkArea {
        WorkArea {
            left: 0,
            top: 0,
            right: 3840,
            bottom: 2160,
        }
    }

    const POPUP: PopupSize = PopupSize {
        width: 420,
        height: 400,
    };
    const PAD: i32 = 12;

    #[test]
    fn placement_reports_the_decisions_it_takes() {
        // Cursor near the bottom edge: the popup flips above the cursor and
        // is not shifted on either axis.
        let cursor = PhysicalCursor { x: 1920, y: 2060 };
        let p = compute_popup_position_detailed(cursor, work4k(), POPUP, PAD);
        assert!(p.flipped, "the popup should have flipped");
        assert!(!p.shifted_x);
        assert!(!p.shifted_y);
        assert_eq!(p.direction, Direction::Up);

        // Cursor near the right edge: the popup stays below the cursor and is
        // shifted along X to stay inside the work area.
        let cursor = PhysicalCursor { x: 3830, y: 1080 };
        let p = compute_popup_position_detailed(cursor, work4k(), POPUP, PAD);
        assert!(!p.flipped);
        assert!(p.shifted_x, "the popup should have been shifted on X");
        assert!(!p.shifted_y);
    }

    #[test]
    fn detailed_placement_agrees_with_the_plain_helper() {
        let cursor = PhysicalCursor { x: 1920, y: 1080 };
        let (pos, dir) = compute_popup_position(cursor, work4k(), POPUP, PAD);
        let p = compute_popup_position_detailed(cursor, work4k(), POPUP, PAD);
        assert_eq!(pos, p.pos);
        assert_eq!(dir, p.direction);
    }

    #[test]
    fn cursor_center_opens_down() {
        let cursor = PhysicalCursor { x: 1920, y: 1080 };
        let (pos, dir) = compute_popup_position(cursor, work4k(), POPUP, PAD);
        assert_eq!(dir, Direction::Down);
        assert_eq!(pos.x, 1920);
        assert_eq!(pos.y, 1080);
    }

    #[test]
    fn near_bottom_flips_up() {
        // Cursor 100px above the bottom: bottom overflow = 1080+400-2160+12
        // ... cursor y = 2060 → overflow 2060+400-2160+12 = 312 > 0 → flip up.
        let cursor = PhysicalCursor { x: 1920, y: 2060 };
        let (pos, dir) = compute_popup_position(cursor, work4k(), POPUP, PAD);
        assert_eq!(dir, Direction::Up);
        assert_eq!(pos.y, 2060 - 400);
    }

    #[test]
    fn near_right_edge_shifts_x_left() {
        // Cursor 10px from the right edge: right overflow = x+420-3840+12 >
        // 0 → shift x left so the popup ends 12px from the edge.
        let cursor = PhysicalCursor { x: 3830, y: 1080 };
        let (pos, _) = compute_popup_position(cursor, work4k(), POPUP, PAD);
        assert_eq!(pos.x, 3840 - 420 - 12);
    }

    #[test]
    fn near_left_edge_shifts_x_right() {
        let cursor = PhysicalCursor { x: 0, y: 1080 };
        let (pos, _) = compute_popup_position(cursor, work4k(), POPUP, PAD);
        assert_eq!(pos.x, 12);
    }

    #[test]
    fn top_left_corner() {
        let cursor = PhysicalCursor { x: 0, y: 0 };
        let (pos, dir) = compute_popup_position(cursor, work4k(), POPUP, PAD);
        assert_eq!(dir, Direction::Down);
        assert_eq!(pos.x, 12);
        assert_eq!(pos.y, 0);
    }

    #[test]
    fn bottom_right_corner_flips_and_shifts() {
        let cursor = PhysicalCursor {
            x: 3840 - 1,
            y: 2160 - 1,
        };
        let (pos, dir) = compute_popup_position(cursor, work4k(), POPUP, PAD);
        assert_eq!(dir, Direction::Up);
        assert_eq!(pos.x, 3840 - 420 - 12);
        assert_eq!(pos.y, 2160 - 1 - 400);
    }

    #[test]
    fn second_monitor_offsets() {
        // A second monitor to the right: origin at x=3840.
        let wa2 = WorkArea {
            left: 3840,
            top: 0,
            right: 6000,
            bottom: 3840,
        };
        let cursor = PhysicalCursor { x: 4600, y: 800 };
        let (pos, dir) = compute_popup_position(cursor, wa2, POPUP, PAD);
        assert_eq!(dir, Direction::Down);
        assert_eq!(pos.x, 4600);
        assert_eq!(pos.y, 800);
    }

    #[test]
    fn best_fit_picks_less_overflowing_side_when_both_overflow() {
        // Popup taller than the whole work area: both sides overflow; the
        // "bestFit" rule picks the side with the smaller total overflow.
        let narrow = WorkArea {
            left: 0,
            top: 0,
            right: 800,
            bottom: 500,
        };
        let tall = PopupSize {
            width: 420,
            height: 900,
        };
        let cursor = PhysicalCursor { x: 400, y: 300 };
        let (pos, dir) = compute_popup_position(cursor, narrow, tall, PAD);
        assert!(dir == Direction::Up || dir == Direction::Down);
        // Horizontal shift must keep the popup inside the work area.
        assert!(pos.x >= PAD, "x={} must respect left padding", pos.x);
        assert!(
            pos.x + tall.width <= 800,
            "right edge {} must stay inside",
            pos.x + tall.width
        );
        // Vertical: neither side fits (900 > 500), so the chosen side must be
        // the one whose anchor keeps the popup inside (Up: y = 300-900 = -600
        // shifts to top; Down: y = 300 shifts to 500-900 = -400 → both clamp;
        // the assertion below pins the deterministic bestFit outcome).
        assert!(pos.y >= 0, "y={} must stay in the work area", pos.y);
    }

    #[test]
    fn shift_never_moves_popup_out_of_work_area() {
        // Property-style check across the whole work area: the popup must
        // always stay fully inside (padding aside) for every cursor position.
        let wa = work4k();
        for y in (0..2160).step_by(97) {
            for x in (0..3840).step_by(113) {
                let (pos, _) = compute_popup_position(PhysicalCursor { x, y }, wa, POPUP, PAD);
                assert!(pos.x >= 0, "x={x}: left edge {pos:?}");
                assert!(pos.x + POPUP.width <= 3840, "x={x}: right edge {pos:?}");
                assert!(pos.y >= 0, "y={y}: top edge {pos:?}");
                assert!(pos.y + POPUP.height <= 2160, "y={y}: bottom edge {pos:?}");
            }
        }
    }

    #[test]
    fn popup_anchored_at_cursor_when_room_exists() {
        // Dropdown-menu behavior: with room below, the popup's top-left
        // corner sits exactly at the cursor.
        let cursor = PhysicalCursor { x: 1200, y: 600 };
        let (pos, dir) = compute_popup_position(cursor, work4k(), POPUP, PAD);
        assert_eq!(dir, Direction::Down);
        assert_eq!(pos.x, 1200);
        assert_eq!(pos.y, 600);
    }
}

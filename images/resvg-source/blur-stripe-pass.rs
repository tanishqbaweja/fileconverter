// Private workspace-layout candidate. The pinned vertical/horizontal functions
// are called as-is; only the independent columns/rows are batched differently.
pub(super) fn within_blur_stripe_plan(width: usize, height: usize, horizontal: bool, vertical: bool)
    -> Option<(usize, usize, usize)> {
    let pixels = width.checked_mul(height)?;
    if pixels == 0 || (!horizontal && !vertical) { return None; }
    // Keep each gathered region small, even on the narrowest valid inputs.
    let stripe = if vertical { cmp::min(32, cmp::max(1, width / 16)) } else { 0 };
    let vertical_pixels = stripe.checked_mul(height)?;
    let incoming = cmp::max(vertical_pixels, if horizontal { width } else { 0 });
    // Non-winning narrow shapes use the original guarded second raster.
    if incoming.checked_add(vertical_pixels)? >= pixels { return None; }
    Some((stripe, incoming, vertical_pixels))
}

fn within_blur_passes(
    expanded: &mut [RGBA8], width: u32, height: u32,
    boxes_horz: &[i32; STEPS], boxes_vert: &[i32; STEPS],
) {
    let w = width as usize;
    let h = height as usize;
    let passes = boxes_horz.iter().zip(boxes_vert.iter());
    let Some((stripe_width, input_pixels, output_pixels)) = within_blur_stripe_plan(
        w, h, boxes_horz.iter().any(|&size| size > 1), boxes_vert.iter().any(|&size| size > 1),
    ) else {
        let mut back = expanded.to_vec();
        let mut back = ImageRefMut::new(width, height, &mut back);
        let mut front = ImageRefMut::new(width, height, expanded);
        for (&horz, &vert) in passes {
            box_blur_impl(((horz - 1) / 2) as usize, ((vert - 1) / 2) as usize, &mut back, &mut front);
        }
        return;
    };

    let mut incoming = vec![RGBA8::default(); input_pixels];
    let mut outgoing = vec![RGBA8::default(); output_pixels];
    for (&horz, &vert) in passes {
        // Every vertical column is independent, even at a stripe boundary.
        // Finish the ENTIRE vertical axis before the horizontal pass. The
        // complete zero halo is never cropped between passes.
        if vert > 1 {
            for x in (0..w).step_by(stripe_width) {
                let span = cmp::min(stripe_width, w - x);
                let count = span * h;
                for (row, compact) in expanded.chunks_exact(w).zip(incoming[..count].chunks_exact_mut(span)) {
                    compact.copy_from_slice(&row[x..x + span]);
                }
                let input = ImageRefMut::new(span as u32, height, &mut incoming[..count]);
                let mut output = ImageRefMut::new(span as u32, height, &mut outgoing[..count]);
                box_blur_vert(((vert - 1) / 2) as usize, &input, &mut output);
                for (row, compact) in expanded.chunks_exact_mut(w).zip(outgoing[..count].chunks_exact(span)) {
                    row[x..x + span].copy_from_slice(compact);
                }
            }
        }
        if horz > 1 {
            for row in expanded.chunks_exact_mut(w) {
                let copy = &mut incoming[..w]; copy.copy_from_slice(row);
                let input = ImageRefMut::new(width, 1, copy);
                let mut output = ImageRefMut::new(width, 1, row);
                box_blur_horz(((horz - 1) / 2) as usize, &input, &mut output);
            }
        }
        // A zero-radius old pass was an identity copy; in place it is a no-op.
    }
}

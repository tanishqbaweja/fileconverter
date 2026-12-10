// Synthetic premultiplied arrays only. No image decoder, parser, or user files.
extern crate self as rgb;
#[repr(C)]
#[derive(Clone, Copy, Default, Debug, PartialEq, Eq)]
pub struct RGBA8 { pub r: u8, pub g: u8, pub b: u8, pub a: u8 }
pub struct ImageRefMut<'a> { data: &'a mut [RGBA8], width: u32, height: u32 }
impl<'a> ImageRefMut<'a> {
    fn new(width: u32, height: u32, data: &'a mut [RGBA8]) -> Self { Self { data, width, height } }
}
#[path = "padded-baseline.rs"] mod baseline;
#[path = "padded-stripe.rs"] mod striped;

fn mixed_pixels(w: u32, h: u32) -> Vec<RGBA8> {
    (0..w as usize * h as usize).map(|i| {
        let x = i % w as usize; let y = i / w as usize;
        let a = ((x * 127 + y * 37 + (x ^ y) * 13) & 255) as u8;
        RGBA8 { r: a / 3, g: a / 2, b: a / 7, a }
    }).collect()
}

#[test]
fn all_rgba_bytes_match_for_stripe_edges_and_multiple_kernel_pairs() {
    let mut cases = 0;
    for w in [1, 2, 3, 7, 15, 16, 17, 31, 32, 33, 63, 64, 65, 127, 128, 129] {
        for h in [1, 2, 3, 7, 16, 31, 33] {
            let source = mixed_pixels(w, h);
            for sx in [0.0, 0.2, 1.0, 2.5, 6.0, 12.0] {
                for sy in [0.0, 0.2, 1.0, 2.5, 6.0, 12.0] {
                    let mut a = source.clone(); let mut b = source.clone();
                    baseline::apply(sx, sy, ImageRefMut::new(w, h, &mut a));
                    striped::apply(sx, sy, ImageRefMut::new(w, h, &mut b));
                    assert_eq!(a, b, "{}x{} sigma {},{}", w, h, sx, sy); cases += 1;
                }
            }
        }
    }
    assert_eq!(cases, 4032); println!("exact-rgba-cases={cases}");
}

#[test]
fn transparent_and_opaque_impulses_at_all_four_halo_edges_are_unchanged() {
    let (w, h) = (130, 41);
    let mut source = vec![RGBA8::default(); w * h];
    for i in [0, w - 1, w * (h - 1), w * h - 1, w * 20 + 31, w * 21 + 32, w * 22 + 33] {
        source[i] = RGBA8 { r: 62, g: 100, b: 200, a: 255 };
    }
    let mut a = source.clone(); let mut b = source;
    baseline::apply(6.0, 6.0, ImageRefMut::new(w as u32, h as u32, &mut a));
    striped::apply(6.0, 6.0, ImageRefMut::new(w as u32, h as u32, &mut b));
    assert_eq!(a, b); assert!(b.iter().any(|p| p.a > 0));
}

#[test]
fn workspace_savings_preserve_guard_and_narrow_fallback() {
    for (w, h, x, y) in [(1, 84, false, true), (79, 1, true, false), (2, 84, false, true)] {
        assert_eq!(striped::within_blur_stripe_plan(w, h, x, y), None);
    }
    assert_eq!(striped::within_blur_stripe_plan(usize::MAX, 2, true, true), None);
    assert_eq!(striped::within_blur_stripe_plan(128, 33, true, false), Some((0, 128, 0)));
    let (columns, incoming, outgoing) = striped::within_blur_stripe_plan(3042, 266, true, true).unwrap();
    assert_eq!((columns, incoming, outgoing), (32, 8512, 8512));
    let baseline = 2 * 3042 * 266 * 4;
    let candidate = (3042 * 266 + incoming + outgoing) * 4;
    assert_eq!((baseline, candidate), (6473376, 3304784));
    println!("workspace-bytes baseline={baseline} candidate={candidate} saved={}", baseline - candidate);
}

#[test]
#[should_panic(expected="bounded blur halo buffers exceed 96 MiB")]
fn old_extent_guard_still_rejects_before_allocating_even_if_stripes_might_fit() {
    striped::apply(6.0, 6.0, ImageRefMut::new(5000, 5000, &mut []));
}

#[test]
fn interleaved_host_timings_are_observations_not_a_speed_gate() {
    use std::time::Instant;
    let (w, h) = (3000, 224);
    let input = mixed_pixels(w, h);
    let mut expected = input.clone();
    baseline::apply(6.0, 6.0, ImageRefMut::new(w, h, &mut expected));
    let mut warmup = input.clone();
    striped::apply(6.0, 6.0, ImageRefMut::new(w, h, &mut warmup)); assert_eq!(expected, warmup);
    for pair in 0..6 {
        for candidate in if pair % 2 == 0 { [false, true] } else { [true, false] } {
            let mut pixels = input.clone();
            let start = Instant::now();
            if candidate { striped::apply(6.0, 6.0, ImageRefMut::new(w, h, &mut pixels)); }
            else { baseline::apply(6.0, 6.0, ImageRefMut::new(w, h, &mut pixels)); }
            let elapsed = start.elapsed().as_micros();
            assert_eq!(expected, pixels);
            println!("host-only pair={pair} candidate={candidate} us={elapsed}");
        }
    }
}

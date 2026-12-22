// rc74 GUI: layout and hit testing. Emits rects as [x,y,w,h,argb,textId].
const Ui = extern struct { w: i32, h: i32, u: i32, sx: i32, sy: i32, nch: i32, steps: i32, cur: i32, playing: i32, bpm10: i32, sel: i32 };
const Out = struct {
    p: [*]i32, max: usize, n: usize = 0,
    fn rect(o: *Out, x: i32, y: i32, w: i32, h: i32, c: u32, t: i32) void {
        if (o.n + 6 > o.max) return;
        for ([_]i32{ x, y, w, h, @bitCast(c), t }, 0..) |v, i| o.p[o.n + i] = v;
        o.n += 6;
    }
};
// channel colours and grid metrics from the original stylesheet
const col = [_]u32{ 0xffff6b5e, 0xffffb238, 0xffe9e05a, 0xff7ad97a, 0xff4fd1c5, 0xff62a8ff, 0xffb48cff, 0xffff7ec0 };
const bar = [_]i32{ 100, 107, 108, 102, 103, 104, 106, 105 }; // play, drums, pattern, open, save, bpm-, bpm, bpm+
const buttons: i32 = bar.len;

fn rows(s: *const Ui) i32 {
    return if (s.sel < 0) s.nch else 73; // piano roll: MIDI 96 down to 24
}

fn colour(s: *const Ui, r: i32) u32 {
    const k: i32 = if (s.sel < 0) r else s.sel;
    const i: usize = @intCast(@mod(k, 8));
    return col[i];
}

export fn ui_build(s: *const Ui, cells: [*]const u8, p: [*]i32, max: i32) i32 {
    var o = Out{ .p = p, .max = @intCast(max) };
    const top = 44 * s.u; const rh = 26 * s.u; const nw = 66 * s.u; const cw = 24 * s.u;
    var r: i32 = 0;
    while (r < rows(s)) : (r += 1) {
        const y = top + r * rh - s.sy;
        if (y + rh < top or y > s.h) continue;
        var t: i32 = 0;
        while (t < s.steps) : (t += 1) {
            const x = nw + t * cw - s.sx;
            if (x + cw < nw or x > s.w) continue;
            const v = cells[@intCast(r * 512 + t)];
            const on = v != 0;
            var c: u32 = if (on) colour(s, r) else if (@mod(t, 4) == 0) 0xff364556 else 0xff2a3542;
            if (s.playing != 0 and t == s.cur) c = if (on) 0xffffffff else 0xff5d7288;
            if (v == 2) c = (c & 0x00ffffff) | 0x99000000;
            o.rect(x + s.u, y + s.u, cw - 2 * s.u, rh - 2 * s.u, c, -1);
        }
        o.rect(0, y + s.u, 5 * s.u, rh - 2 * s.u, colour(s, r), -1);
        o.rect(5 * s.u, y + s.u, nw - 7 * s.u, rh - 2 * s.u, 0xff2c3948, if (s.sel < 0) r else 200 + 96 - r);
    }
    o.rect(0, 0, s.w, top, 0xff12171c, -1);
    const bw = @divTrunc(s.w, buttons);
    for (bar, 0..) |id, i| {
        const t: i32 = if (id == 100 and s.playing != 0) 101 else id;
        o.rect(@as(i32, @intCast(i)) * bw + s.u, 4 * s.u, bw - 2 * s.u, top - 8 * s.u, 0xff2c3948, t);
    }
    return @intCast(o.n);
}

// Returns a button id, 1000+row for a name, 100000+row*512+step for a cell, or -1.
export fn ui_hit(s: *const Ui, x: i32, y: i32) i32 {
    const top = 44 * s.u;
    if (y < top) {
        const i = @divTrunc(x, @max(1, @divTrunc(s.w, buttons)));
        return if (i >= 0 and i < buttons) bar[@intCast(i)] else -1;
    }
    const r = @divTrunc(y - top + s.sy, 26 * s.u);
    if (r >= rows(s)) return -1;
    if (x < 66 * s.u) return 1000 + r;
    const t = @divTrunc(x - 66 * s.u + s.sx, 24 * s.u);
    return if (t < s.steps) 100000 + r * 512 + t else -1;
}

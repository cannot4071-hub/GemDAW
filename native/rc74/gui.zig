// rc74 native UI. Zig owns geometry, responsive layout, display-list generation and hit testing.
// Java is deliberately limited to Canvas painting and Android platform/file services.
const Ui = extern struct {
    w: i32, h: i32, u: i32, sx: i32, sy: i32, nch: i32, steps: i32,
    cur: i32, playing: i32, bpm10: i32, sel: i32,
    tab: i32, top: i32, bottom: i32, velocity: i32, popup: i32,
    oled: i32, zoom: i32, scroll: i32, swing: i32, pat: i32, track: i32,
};
const Out = struct {
    p: [*]i32, max: usize, n: usize = 0,
    fn rect(o: *Out, x: i32, y: i32, w: i32, h: i32, c: u32, action: i32, label_id: i32) void {
        if (o.n + 7 > o.max) return;
        for ([_]i32{ x, y, w, h, @bitCast(c), action, label_id }, 0..) |v, i| o.p[o.n + i] = v;
        o.n += 7;
    }
};
const bg: u32 = 0xff1a2129;
const panel: u32 = 0xff12171c;
const button: u32 = 0xff2c3948;
const edge: u32 = 0xff2c3948;
const accent: u32 = 0xffffb238;
const green: u32 = 0xff7ad97a;
const red: u32 = 0xffff6b5e;
const cols = [_]u32{ 0xffff6b5e, 0xffffb238, 0xffe9e05a, 0xff7ad97a, 0xff4fd1c5, 0xff62a8ff, 0xffb48cff, 0xffff7ec0 };

fn r(o: *Out, x: i32, y: i32, w: i32, h: i32, c: u32) void { o.rect(x,y,w,h,c,-1,-1); }
fn b(o: *Out, x: i32, y: i32, w: i32, h: i32, label_id: i32, action: i32, active: bool) void {
    o.rect(x,y,w,h,if(active) accent else button,action,label_id);
}
fn label(o: *Out, x: i32, y: i32, w: i32, h: i32, id: i32) void { o.rect(x,y,w,h,bg,-1,id); }
fn textColour(o: *Out, x: i32, y: i32, w: i32, h: i32, id: i32) void { o.rect(x,y,w,h,panel,-1,id); }
fn tabName(t: i32) i32 { return 300+t; }
fn drawHeader(o: *Out, s: *const Ui) i32 {
    const u = @max(1,s.u); const h = 34*u; const tabs = [_]i32{0,1,2,3,4,5,6,7,8};
    r(o,0,0,s.w,h,0xff12171c);
    b(o,5*u,5*u,48*u,24*u,100,100,s.playing != 0);
    label(o,58*u,5*u,72*u,24*u,320);
    b(o,134*u,5*u,42*u,24*u,321,120,false);
    label(o,180*u,5*u,32*u,24*u,322);
    b(o,214*u,5*u,50*u,24*u,323,123,false);
    b(o,266*u,5*u,34*u,24*u,324,121,false);
    b(o,302*u,5*u,46*u,24*u,325,122,false);
    const y = h; const gap = 4*u; const tw = @max(32*u,@divTrunc(s.w-10*u,9));
    r(o,0,y,s.w,34*u,0xff12171c);
    for(tabs,0..) |t,i| {
        const x = 5*u + @as(i32,@intCast(i))*tw;
        if(x+tw > s.w) break;
        b(o,x,y+5*u,tw-gap,24*u,tabName(t),200+t,s.tab==t);
    }
    return h*2;
}
fn drawGrid(o: *Out, s: *const Ui, cells: [*]const u8, top: i32) void {
    const u=@max(1,s.u);
    const rhythm: i32 = if(s.tab==0) 28*u else 21*u;
    const cell_h: i32 = if(s.tab==0) 24*u else 17*u;
    const nw: i32 = if(s.tab==0) 119*u else 46*u;
    const cw=24*u;
    const count: i32 = if (s.sel < 0) s.nch else 73;
    var row: i32=0;
    while(row<count):(row+=1){
        const y=top+row*rhythm-s.sy;
        if(y+rhythm<top or y>s.h) continue;
        const cy=y+@divTrunc(rhythm-cell_h,2);
        if(s.tab==1){
            const pitch=96-row;
            const semitone=@mod(pitch,12);
            const black=semitone==1 or semitone==3 or semitone==6 or semitone==8 or semitone==10;
            r(o,nw-s.sx,cy,s.steps*cw,cell_h,if(black) 0xff141a21 else 0xff0e1318);
        }
        var step: i32=0;
        while(step<s.steps):(step+=1){
            const x=nw+step*cw-s.sx;
            if(x+cw<nw or x>s.w) continue;
            const v=cells[@intCast(row*512+step)];
            if(s.tab==1){
                if(v==1){
                    var note_steps: i32=1;
                    while(step+note_steps<s.steps and cells[@intCast(row*512+step+note_steps)]==2):(note_steps+=1){}
                    r(o,x,cy,@max(4*u,note_steps*cw-u),cell_h-u,cols[@intCast(@mod(s.sel,8))]);
                }
                const line:u32=if(@mod(step,16)==0) 0x44ffffff else if(@mod(step,4)==0) 0x22ffffff else 0x0dffffff;
                r(o,x,cy,u,cell_h,line);
                if(s.playing!=0 and step==s.cur) r(o,x,cy,2*u,cell_h,0xffffffff);
            }else{
                var color:u32=if(v!=0) cols[@intCast(@mod(row,8))] else if(@mod(step,4)==0) 0xff364556 else 0xff2a3542;
                if(v==2) color=(color&0x00ffffff)|0x99000000;
                r(o,x,cy,cw-2*u,cell_h,color);
                if(s.playing!=0 and step==s.cur){
                    r(o,x,cy,cw-2*u,2*u,0xffffffff);
                    r(o,x,cy+cell_h-2*u,cw-2*u,2*u,0xffffffff);
                    r(o,x,cy,2*u,cell_h,0xffffffff);
                    r(o,x+cw-4*u,cy,2*u,cell_h,0xffffffff);
                }
            }
        }
        if(s.tab==0){
            o.rect(5*u,cy,64*u,cell_h,button,1000+row,400+row);
            r(o,5*u,cy,5*u,cell_h,cols[@intCast(@mod(row,8))]);
            o.rect(71*u,cy,22*u,cell_h,0xff12171c,2000+row,-1);
            o.rect(95*u,cy,22*u,cell_h,button,3000+row,3900+row);
        }else{
            const semitone=@mod(96-row,12);
            const black=semitone==1 or semitone==3 or semitone==6 or semitone==8 or semitone==10;
            o.rect(0,cy,nw,cell_h,if(black) 0xff222222 else 0xffe8edf2,1000+row,500+96-row);
        }
    }
}
fn drawDrawer(o: *Out,s:*const Ui,y0:i32,top:bool) i32 {
    const u=@max(1,s.u); const open=if(top) s.top!=0 else s.bottom!=0;
    const h: i32 = if (open) (if (top) 58*u else 66*u) else 24*u;
    const y=if(top) y0 else s.h-h;
    r(o,0,y,s.w,h,0xff12171c); r(o,0,y,s.w,1,edge);
    const label_id: i32 = if(top) 330 else 331;
    label(o,7*u,y+2*u,95*u,13*u,label_id);
    b(o,@divTrunc(s.w-72*u,2),y+2*u,72*u,13*u,332,if(top) 130 else 131,false);
    if(open){
        const names=if(top) [_]i32{340,341,342,343,344,345,346,347} else [_]i32{350,351,352,353,354,355,356,357};
        const acts=if(top) [_]i32{140,141,142,143,144,145,146,147} else [_]i32{150,151,152,153,154,155,156,157};
        const bw=@max(64*u,@divTrunc(s.w-12*u,4));
        for(names,0..) |n,i| b(o,6*u+@as(i32,@intCast(i%4))*bw,y+19*u+@as(i32,@intCast(i/4))*17*u,bw-3*u,15*u,n,acts[i],false);
    }
    return h;
}
fn drawPopup(o:*Out,s:*const Ui,top:i32) void {
    if(s.popup==0)return;
    const u=@max(1,s.u); const w=@min(s.w-16*u,620*u); const h=@min(s.h-24*u,420*u);
    const x=@divTrunc(s.w-w,2); const y=@max(top+6*u,@divTrunc(s.h-h,2));
    r(o,0,0,s.w,s.h,0xaa000000); r(o,x,y,w,h,0xff12171c); r(o,x,y,w,34*u,0xff12171c); r(o,x,y,w,1,edge);
    const title: i32 = switch (s.popup) { 1 => 360, 2 => 361, 3 => 362, 4 => 363, 5 => 364, 6 => 365, 7 => 366, 8 => 367, else => 368 };
    label(o,x+12*u,y+8*u,w-64*u,20*u,title); b(o,x+w-40*u,y+4*u,34*u,26*u,369,199,false);
    const bx=x+12*u; var yy=y+44*u; const bw=@min(w-24*u,360*u);
    switch(s.popup){
        1=>{ // File
            b(o,bx,yy,bw,32*u,370,160,false); yy+=38*u;
            b(o,bx,yy,bw,32*u,371,161,false); yy+=38*u;
            b(o,bx,yy,bw,32*u,372,162,false); yy+=38*u;
            b(o,bx,yy,bw,32*u,373,163,false); yy+=38*u;
            b(o,bx,yy,bw,32*u,375,164,false);
            label(o,bx,yy+44*u,bw,34*u,374);
        },
        2=>{ // Settings
            const ids = [_]i32{380,381,382,383,384}; const acts = [_]i32{170,171,172,173,174};
            for(ids,0..) |id,i| { b(o,bx,yy,bw,34*u,id,acts[i],false); yy+=40*u; }
        },
        3=>{label(o,bx,yy,bw,40*u,390); b(o,bx,yy+52*u,90*u,30*u,391,199,true);},
        4=>{
            b(o,bx,yy,bw,30*u,600,180,false); yy+=36*u;
            b(o,bx,yy,bw,30*u,601,181,false); yy+=36*u;
            b(o,bx,yy,bw,30*u,602,182,false); yy+=36*u;
            b(o,bx,yy,bw,30*u,603,183,false); yy+=36*u;
            b(o,bx,yy,bw,30*u,604,184,false); yy+=36*u;
            b(o,bx,yy,bw,30*u,605,185,false);
        },
        5=>{
            b(o,bx,yy,bw,30*u,710,190,false); yy+=36*u;
            b(o,bx,yy,bw,30*u,712,193,false); yy+=36*u;
            b(o,bx,yy,bw,30*u,713,194,false); yy+=36*u;
            label(o,bx,yy,bw,40*u,711);
        },
        6=>{b(o,bx,yy,bw,30*u,720,191,false); yy+=38*u; b(o,bx,yy,bw,30*u,721,192,false);},
        7=>{b(o,bx,yy,bw,30*u,730,162,false); yy+=38*u; label(o,bx,yy,bw,40*u,731);},
        8=>{label(o,bx,yy,bw,40*u,740); b(o,bx,yy+52*u,90*u,30*u,741,163,true); b(o,bx+100*u,yy+52*u,90*u,30*u,742,199,false);},
        else=>{},
    }
}
export fn ui_build(s:*const Ui,cells:[*]const u8,p:[*]i32,max:i32)i32{
    var o=Out{.p=p,.max=@intCast(max)};
    r(&o,0,0,s.w,s.h,if(s.oled!=0) 0xff000000 else bg);
    const head=drawHeader(&o,s);
    var content_top=head;
    if(s.tab==0 or s.tab==1){
        const dh=drawDrawer(&o,s,content_top,true); content_top+=dh;
        const bottom: i32 = if (s.bottom != 0) 66*@max(1,s.u) else 24*@max(1,s.u);
        const view_bottom=s.h-bottom;
        if(s.tab==0) drawGrid(&o,s,cells,content_top) else drawGrid(&o,s,cells,content_top);
        _=view_bottom;
        _=drawDrawer(&o,s,0,false);
        if(s.tab==1 and s.velocity!=0){
            const vy=s.h-bottom-66*@max(1,s.u); r(&o,0,vy,s.w,64*@max(1,s.u),panel);
            label(&o,8*@max(1,s.u),vy+8*@max(1,s.u),80*@max(1,s.u),18*@max(1,s.u),333);
        }
    } else {
        const dh=drawDrawer(&o,s,head,true);
        const u=@max(1,s.u); const y=head+dh+12*u;
        r(&o,0,s.h-24*u,s.w,24*u,0xff12171c); r(&o,0,s.h-24*u,s.w,1,edge);
        label(&o,7*u,s.h-22*u,95*u,18*u,331); b(&o,@divTrunc(s.w-72*u,2),s.h-22*u,72*u,18*u,332,131,false);
        const page: i32 = switch (s.tab) { 2 => 750, 3 => 751, 4 => 752, 5 => 753, 6 => 754, 7 => 755, 8 => 756, else => 757 };
        label(&o,12*u,y,s.w-24*u,30*u,page);
        if(s.tab==3){
            label(&o,12*u,y+38*u,s.w-24*u,24*u,600);
            b(&o,12*u,y+72*u,110*u,32*u,608,186,false);
            b(&o,128*u,y+72*u,110*u,32*u,609,187,false);
            b(&o,12*u,y+112*u,110*u,32*u,606,188,false);
            b(&o,128*u,y+112*u,110*u,32*u,607,189,false);
            b(&o,12*u,y+152*u,110*u,32*u,605,195,false);
        }
        if(s.tab==4){
            b(&o,12*u,y+42*u,220*u,34*u,758,196,false);
            b(&o,12*u,y+84*u,220*u,34*u,759,197,false);
        }
        if(s.tab==5){ const fw=@divTrunc(s.w-36*u,2); b(&o,12*u,y+42*u,fw,32*u,370,160,false); b(&o,24*u+fw,y+42*u,fw,32*u,371,161,false); b(&o,12*u,y+82*u,fw,32*u,372,162,false); b(&o,24*u+fw,y+82*u,fw,32*u,373,163,false); }
        if(s.tab==6){ b(&o,12*u,y+42*u,220*u,32*u,380,170,false); b(&o,12*u,y+80*u,220*u,32*u,381,171,false); b(&o,12*u,y+118*u,220*u,32*u,382,172,false); }
        if(s.tab==7){ b(&o,12*u,y+42*u,120*u,32*u,391,145,false); }
        if(s.tab==8){ b(&o,12*u,y+42*u,180*u,32*u,720,191,false); }
    }
    drawPopup(&o,s,head);
    return @intCast(o.n);
}
export fn ui_hit(s:*const Ui,x:i32,y:i32)i32{
    const u=@max(1,s.u); const head=68*u;
    if(s.popup!=0){
        const w=@min(s.w-16*u,620*u); const h=@min(s.h-24*u,420*u); const px=@divTrunc(s.w-w,2); const py=@max(head+6*u,@divTrunc(s.h-h,2));
        if(x<px or x>px+w or y<py or y>py+h)return -1;
        if(x>px+w-48*u and y<py+36*u)return 199;
        const yy=py+44*u; const bx=px+12*u;
        if(s.popup==1){if(y>=yy and y<yy+32*u)return 160;if(y>=yy+38*u and y<yy+70*u)return 161;if(y>=yy+76*u and y<yy+108*u)return 162;if(y>=yy+114*u and y<yy+146*u)return 163;if(y>=yy+152*u and y<yy+184*u)return 164;}
        if(s.popup==2){if(y>=yy and y<yy+200*u)return 170+@divTrunc(y-yy,40*u);}
        if(s.popup==3)return 199;
        if(s.popup==4){
            if(y>=yy and y<yy+30*u)return 180;
            if(y>=yy+36*u and y<yy+66*u)return 181;
            if(y>=yy+72*u and y<yy+102*u)return 182;
            if(y>=yy+108*u and y<yy+138*u)return 183;
            if(y>=yy+144*u and y<yy+174*u)return 184;
            if(y>=yy+180*u and y<yy+210*u)return 185;
        }
        if(s.popup==5){if(y>=yy and y<yy+30*u)return 190;if(y>=yy+36*u and y<yy+66*u)return 193;if(y>=yy+72*u and y<yy+102*u)return 194;}
        if(s.popup==6){if(y>=yy and y<yy+30*u)return 191;if(y>=yy+38*u and y<yy+68*u)return 192;}
        if(s.popup==7 and y>=yy and y<yy+30*u)return 162;
        if(s.popup==8){if(y>=yy+52*u and x<bx+95*u)return 163;if(y>=yy+52*u)return 199;}
        return -1;
    }
    if(y<34*u){if(x<54*u)return 100;if(x>=134*u and x<176*u)return 120;if(x>=214*u and x<264*u)return 123;if(x>=266*u and x<300*u)return 121;if(x>=302*u and x<348*u)return 122;return -1;}
    if(y<68*u){const tw=@max(32*u,@divTrunc(s.w-8*u,9));const t=@divTrunc(x-4*u,tw);return if(t>=0 and t<9) 200+t else -1;}
    const top_open=if(s.top!=0) 58*u else 24*u;
    if(y>=68*u and y<68*u+top_open){
        if(y<68*u+17*u)return 130;
        const row=@divTrunc(y-(68*u+19*u),17*u);
        const col=@divTrunc(x-6*u,@max(1,@divTrunc(s.w-12*u,4)));
        if(row>=0 and row<2 and col>=0 and col<4)return 140+row*4+col;
        return -1;
    }
    const bottom_h=if(s.tab==0 or s.tab==1) (if(s.bottom!=0) 66*u else 24*u) else 24*u;
    const bottom_y=s.h-bottom_h;
    if(y>=bottom_y){
        if(s.tab!=0 and s.tab!=1)return 131;
        if(s.bottom==0 or y<bottom_y+24*u)return 131;
        const row=@divTrunc(y-(bottom_y+19*u),17*u);
        const col=@divTrunc(x-6*u,@max(1,@divTrunc(s.w-12*u,4)));
        if(row>=0 and row<2 and col>=0 and col<4)return 150+row*4+col;
        return -1;
    }
    if(s.tab==0 or s.tab==1){
        if(s.tab==1 and s.velocity!=0 and y>s.h-150*u)return 133;
        const rhythm: i32 = if(s.tab==0) 28*u else 21*u;
        const row=@divTrunc(y-(68*u+top_open)+s.sy,rhythm);if(row<0)return -1;
        if(s.tab==0){
            if(x<71*u)return 1000+row;
            if(x<95*u)return 2000+row;
            if(x<119*u)return 3000+row;
            const step=@divTrunc(x-119*u+s.sx,24*u);return if(step>=0 and step<s.steps) 100000+row*512+step else -1;
        }
        if(x<46*u)return 1000+row;
        const step=@divTrunc(x-46*u+s.sx,24*u);return if(step>=0 and step<s.steps) 100000+row*512+step else -1;
    }
    const page_y=68*u+top_open+12*u;
    if(s.tab==3){
        if(y>=page_y+72*u and y<page_y+104*u)return if(x<124*u) 186 else 187;
        if(y>=page_y+112*u and y<page_y+144*u)return if(x<124*u) 188 else 189;
        if(y>=page_y+152*u and y<page_y+184*u)return 195;
    }
    if(s.tab==4){if(y>=page_y+42*u and y<page_y+76*u)return 196;if(y>=page_y+84*u and y<page_y+118*u)return 197;}
    if(s.tab==5){const fw=@divTrunc(s.w-36*u,2);if(y>=page_y+42*u and y<page_y+74*u)return if(x<18*u+fw) 160 else 161;if(y>=page_y+82*u and y<page_y+114*u)return if(x<18*u+fw) 162 else 163;}
    if(s.tab==6 and y>=page_y+42*u and y<page_y+150*u)return 170+@divTrunc(y-(page_y+42*u),38*u);
    if(s.tab==7 and y>=page_y+42*u and y<page_y+74*u)return 145;
    if(s.tab==8 and y>=page_y+42*u and y<page_y+74*u)return 191;
    return -1;
}

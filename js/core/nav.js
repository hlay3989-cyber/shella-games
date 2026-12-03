/* =============================================
   الشريط السفلي + نقاط الهيدر + حركات عامة
   ============================================= */
.points-pill{display:inline-flex;align-items:center;gap:6px;height:42px;padding:0 14px;border-radius:var(--r-full);background:var(--surface);border:1px solid var(--border);font-weight:800;font-size:var(--fs-sm);color:var(--text);transition:transform .25s cubic-bezier(.34,1.56,.64,1),background var(--t-fast)}
.points-pill:active{transform:scale(.93)}
.points-pill.bump{animation:ppBump .6s cubic-bezier(.34,1.56,.64,1)}
@keyframes ppBump{0%{transform:scale(1)}40%{transform:scale(1.18);background:var(--primary-soft)}100%{transform:scale(1)}}

/* لما الشريط ظاهر نسيب مكان تحت للمحتوى */
body.has-nav .screen{padding-bottom:calc(112px + env(safe-area-inset-bottom))}
body.has-nav .toasts{bottom:calc(104px + env(safe-area-inset-bottom))}

.bottom-nav{position:fixed;left:0;right:0;bottom:0;z-index:60;display:flex;align-items:flex-end;justify-content:space-around;
  padding:8px 8px calc(8px + env(safe-area-inset-bottom));
  background:color-mix(in srgb,var(--bg-elevated) 90%,transparent);
  -webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px);
  border:1px solid var(--border);border-bottom:0;border-radius:26px 26px 0 0;
  box-shadow:0 -8px 28px rgba(0,0,0,.35);
  transition:transform .45s cubic-bezier(.34,1.2,.64,1),opacity .3s}
.bottom-nav.hide{transform:translateY(120%);opacity:0;pointer-events:none}

.nav-item{flex:1;display:flex;flex-direction:column;align-items:center;gap:3px;padding:6px 2px;color:var(--text-muted);font-weight:700;font-size:11px;position:relative;-webkit-tap-highlight-color:transparent}
.nav-ico{width:46px;height:34px;border-radius:17px;display:flex;align-items:center;justify-content:center;transition:background .3s,transform .4s cubic-bezier(.34,1.56,.64,1),color .3s}
.nav-ico svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.nav-item:active .nav-ico{transform:scale(.86)}
.nav-item.active{color:var(--primary)}
.nav-item.active .nav-ico{background:var(--primary-soft);transform:translateY(-3px) scale(1.08)}
.nav-item.active .nav-lbl{color:var(--text)}
.nav-item.pop .nav-ico{animation:navPop .5s cubic-bezier(.34,1.56,.64,1)}
@keyframes navPop{0%{transform:scale(.7)}60%{transform:translateY(-6px) scale(1.18)}100%{transform:translateY(-3px) scale(1.08)}}

/* زرار صورتك في النص */
.nav-center{flex:1;display:flex;flex-direction:column;align-items:center;gap:3px;margin-top:-26px;color:var(--text-muted);font-weight:700;font-size:11px}
.nav-avatar{width:60px;height:60px;border-radius:50%;padding:3px;background:var(--gradient-brand);box-shadow:0 8px 22px rgba(124,92,255,.45);transition:transform .4s cubic-bezier(.34,1.56,.64,1),box-shadow .3s;display:flex;align-items:center;justify-content:center;overflow:hidden}
.nav-avatar .avatar{width:100%;height:100%;border:3px solid var(--bg-elevated);background:var(--surface)}
.nav-avatar .q{font-size:22px;font-weight:800;color:#fff}
.nav-center:active .nav-avatar{transform:scale(.9)}
.nav-center.active .nav-avatar{transform:translateY(-3px) scale(1.07);box-shadow:0 12px 28px rgba(124,92,255,.65)}
.nav-center.active{color:var(--text)}

/* دخول ناعم للصفحات والكروت بالتتابع */
.screen>*{animation:itemIn .45s cubic-bezier(.22,1,.36,1) both}
.screen>*:nth-child(1){animation-delay:.02s}.screen>*:nth-child(2){animation-delay:.07s}.screen>*:nth-child(3){animation-delay:.12s}
.screen>*:nth-child(4){animation-delay:.17s}.screen>*:nth-child(5){animation-delay:.22s}.screen>*:nth-child(n+6){animation-delay:.27s}
@keyframes itemIn{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
.menu-card,.list-item,.card{transition:transform .2s cubic-bezier(.34,1.56,.64,1),background var(--t-fast),border-color var(--t-fast),box-shadow var(--t-fast)}
.menu-card:active,button.list-item:active{transform:scale(.97)}

.soon-card{text-align:center;padding:var(--s-xl) var(--s-md)}
.soon-card .big{font-size:54px;margin-bottom:var(--s-sm);display:inline-block;animation:floaty 3s ease-in-out infinite}
@keyframes floaty{50%{transform:translateY(-8px) rotate(4deg)}}

@media (prefers-reduced-motion:reduce){
  .screen>*,.soon-card .big,.nav-item.pop .nav-ico,.points-pill.bump{animation:none!important}
  .bottom-nav,.nav-ico,.nav-avatar{transition:none}
}

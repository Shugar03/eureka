// The "Eureka Visual Kit" baked into every sandboxed demo: a snapshot of the
// app's theme as CSS variables, soft defaults for controls, and a tiny
// window.Eureka SDK (HiDPI canvas, cartesian plane, pause-aware rAF loop,
// runtime error reporting to the host). Everything is inline: the CSP forbids
// any network and the iframe's origin is opaque, so the theme travels as data.

const THEME_VARS = ["--bg", "--surface", "--border", "--text", "--muted", "--accent", "--viz-a", "--viz-b", "--viz-c", "--viz-d", "--ok", "--warn", "--bad"] as const;

interface EurekaTheme {
  dark: boolean;
  reducedMotion: boolean;
  font: string;
  colors: Record<string, string>;
}

function readTheme(): EurekaTheme {
  const colors: Record<string, string> = {};
  let font = "Outfit, system-ui, sans-serif";
  let dark = true;
  let reducedMotion = false;
  try {
    // In desk mode .desk overrides the palette under :root.
    const cs = getComputedStyle(document.querySelector(".desk") ?? document.documentElement);
    for (const v of THEME_VARS) colors[v] = cs.getPropertyValue(v).trim();
    font = cs.getPropertyValue("--font").trim() || font;
    const theme = document.documentElement.dataset.theme;
    dark = theme === "light" ? false : theme === "system" ? !!window.matchMedia?.("(prefers-color-scheme: dark)").matches : true;
    reducedMotion = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  } catch {
    /* jsdom or no document: sane defaults stay */
  }
  return { dark, reducedMotion, font, colors };
}

const KIT_SCRIPT = `(function(){var T=__THEME__;
function err(m){try{if(window.Eureka&&Eureka.onError)Eureka.onError(m);parent.postMessage({eureka:'demo-error',message:String(m&&m.message||m)},'*')}catch(e){}}
addEventListener('error',function(e){err(e.message||'Error en la demo')});
addEventListener('unhandledrejection',function(e){err(e.reason||'promesa rechazada')});
var paused=false,raf=0,cbs=[],last=0;
function tick(ts){raf=0;last=ts;for(var i=0;i<cbs.length;i++){try{cbs[i](ts)}catch(e){err(e)}}if(cbs.length&&!paused)raf=requestAnimationFrame(tick)}
addEventListener('message',function(e){var d=e.data||{};if(d.eureka==='demo-pause'){paused=!!d.paused;last=0;if(!paused&&cbs.length&&!raf)raf=requestAnimationFrame(tick)}});
window.Eureka={theme:T,reducedMotion:!!T.reducedMotion,onError:null,
fitCanvas:function(c,w,h){var dpr=Math.min(3,window.devicePixelRatio||1),W=w||c.clientWidth||300,H=h||c.clientHeight||150;c.width=Math.round(W*dpr);c.height=Math.round(H*dpr);c.style.width=W+'px';c.style.height=H+'px';var ctx=c.getContext&&c.getContext('2d');if(ctx)ctx.setTransform(dpr,0,0,dpr,0,0);return{ctx:ctx,width:W,height:H,dpr:dpr}},
plane:function(c,o){o=o||{};var xr=o.x_range||[-6,6],yr=o.y_range||[-4,4],f=Eureka.fitCanvas(c),ctx=f.ctx;var sx=f.width/(xr[1]-xr[0]),sy=f.height/(yr[1]-yr[0]);
function toX(x){return(x-xr[0])*sx}function toY(y){return f.height-(y-yr[0])*sy}
function fromX(px){return xr[0]+px/sx}function fromY(py){return yr[0]+(f.height-py)/sy}
function nice(a,b){var s=Math.abs(b-a)/6||1,p=Math.pow(10,Math.floor(Math.log10(s))),n=s/p;return(n>=5?5:n>=2?2:1)*p}
function line(a,b,c2,d){ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(c2,d);ctx.stroke()}
function drawGrid(){if(!ctx)return;ctx.clearRect(0,0,f.width,f.height);ctx.strokeStyle=T.colors['--border']||'#888';ctx.lineWidth=1;ctx.globalAlpha=.45;var st=nice(xr[0],xr[1]),x,y;for(x=Math.ceil(xr[0]/st)*st;x<=xr[1]+st/2;x+=st)line(toX(x),0,toX(x),f.height);st=nice(yr[0],yr[1]);for(y=Math.ceil(yr[0]/st)*st;y<=yr[1]+st/2;y+=st)line(0,toY(y),f.width,toY(y));ctx.globalAlpha=1;ctx.strokeStyle=T.colors['--muted']||'#999';if(yr[0]<=0&&0<=yr[1])line(0,toY(0),f.width,toY(0));if(xr[0]<=0&&0<=xr[1])line(toX(0),0,toX(0),f.height)}
function drawCurve(fn,color){if(!ctx)return;ctx.strokeStyle=color||T.colors['--viz-a']||'#7db';ctx.lineWidth=2;ctx.beginPath();var pen=false;for(var i=0;i<=f.width;i++){var y;try{y=fn(fromX(i))}catch(e){y=NaN}if(isFinite(y)){var py=toY(y);if(py>-f.height&&py<2*f.height){pen?ctx.lineTo(i,py):ctx.moveTo(i,py);pen=true}else pen=false}else pen=false}ctx.stroke()}
function arrow(x0,y0,x1,y1){var a=Math.atan2(y1-y0,x1-x0);line(x0,y0,x1,y1);ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x1-9*Math.cos(a-.45),y1-9*Math.sin(a-.45));ctx.lineTo(x1-9*Math.cos(a+.45),y1-9*Math.sin(a+.45));ctx.closePath();ctx.fill()}
function drawVector(x0,y0,x1,y1,color,label){if(!ctx)return;ctx.strokeStyle=ctx.fillStyle=color||T.colors['--viz-b']||'#e8b';ctx.lineWidth=2;arrow(toX(x0),toY(y0),toX(x1),toY(y1));if(label){ctx.font='12px '+T.font;ctx.fillText(label,toX(x1)+6,toY(y1)-6)}}
function drawPoint(x,y,color,label){if(!ctx)return;ctx.fillStyle=color||T.colors['--viz-c']||'#fd8';ctx.beginPath();ctx.arc(toX(x),toY(y),4,0,7);ctx.fill();if(label){ctx.font='12px '+T.font;ctx.fillText(label,toX(x)+7,toY(y)-7)}}
return{ctx:ctx,width:f.width,height:f.height,toX:toX,toY:toY,fromX:fromX,fromY:fromY,drawGrid:drawGrid,drawCurve:drawCurve,drawVector:drawVector,drawPoint:drawPoint}},
loop:function(fn){if(cbs.indexOf(fn)<0)cbs.push(fn);if(!paused&&!raf)raf=requestAnimationFrame(tick);return function(){var i=cbs.indexOf(fn);if(i>=0)cbs.splice(i,1)}}};
})();`;

function kitStyle(t: EurekaTheme): string {
  const vars = Object.entries(t.colors)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}:${v}`)
    .join(";");
  return `:root{${vars};color-scheme:${t.dark ? "dark" : "light"}}` +
    `:where(body){margin:0;background:var(--bg,#161b25);color:var(--text,#f2f3f5);font-family:${t.font}}` +
    `:where(input[type=range]){accent-color:var(--accent);width:100%}` +
    `:where(button){font:inherit;color:var(--text);background:var(--surface,rgba(128,128,128,.12));border:1px solid var(--border,#8884);border-radius:8px;padding:4px 10px;cursor:pointer}` +
    `.ek-card{border:1px solid var(--border);border-radius:10px;padding:10px 12px;background:var(--surface,transparent)}` +
    `.ek-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}` +
    `.ek-readout{font-variant-numeric:tabular-nums;color:var(--muted);font-size:12px}` +
    `@media (prefers-reduced-motion:reduce){*{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}}`;
}

/** Style + script to inject right after the CSP meta in a demo document. */
export function eurekaKit(): string {
  const t = readTheme();
  // "<" is escaped so no value can ever close the <script> tag early.
  const themeJson = JSON.stringify({ dark: t.dark, reducedMotion: t.reducedMotion, font: t.font, colors: t.colors }).replace(/</g, "\\u003c");
  return `<style data-eureka-kit>${kitStyle(t)}</style><script data-eureka-kit>${KIT_SCRIPT.replace("__THEME__", themeJson)}</script>`;
}

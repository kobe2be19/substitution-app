// Server-rendered Tribune pages, so search engines and social cards see real titles and previews.
//   /tribune               front page (latest pieces)
//   /tribune/account       sign in by email link, subscribe, manage billing
//   /tribune/review/:id    editor review of a pending draft (one-time link from the approval email)
//   /tribune/:slug         article: free preview for everyone; members' browsers load the rest
import { env, esc, page, publishedList, articleBySlug, articleUrl, fmtDate, cleanHtml, sourcesHtml, db, sha256, safeEqual, SITE_URL } from "../lib/tribune.mjs";

const SB = () => JSON.stringify({ url: env("SUPABASE_URL", "").replace(/\/$/, ""), anon: env("SUPABASE_ANON_KEY", "") });

// Token handling shared by the article and account pages (Supabase email-link sign-in).
const AUTH_JS = `
const SB=__SB__;
function tok(){try{return localStorage.getItem('tribune_token')}catch(e){return null}}
(function(){const h=new URLSearchParams(location.hash.slice(1));const t=h.get('access_token');
if(t){try{localStorage.setItem('tribune_token',t)}catch(e){}history.replaceState(null,'',location.pathname+location.search)}})();
async function api(p,o={}){const t=tok();const r=await fetch(p,{...o,headers:{'Content-Type':'application/json',...(t?{Authorization:'Bearer '+t}:{}),...(o.headers||{})}});return r.json().catch(()=>({}))}
`;

function frontPage(items) {
  const list = items.map((a) => `<a class="item" href="/tribune/${esc(a.slug)}">
<div class="kick">${esc(a.series)} · ${fmtDate(a.published_at)}</div><div class="t">${esc(a.title)}</div>
${a.dek ? `<div class="d">${esc(a.dek)}</div>` : ""}</a>`).join("");
  return page({
    title: "The Substitution Tribune",
    description: "Analysis, strategy and the decisions that swing games, across the NBA, WNBA and college basketball.",
    url: `${SITE_URL()}/tribune`,
    body: `<main class="wrap"><div class="kick">Analysis · Strategy · The decisions that swing games</div>
<h1>The Substitution Tribune</h1>
<p class="dek">Analysis, strategy and the decisions that swing games, across the NBA, WNBA and college basketball.</p>
<p><a class="btn" href="/tribune/account">Subscribe</a></p>
<div class="list">${list || '<p class="note">The first issue is on its way.</p>'}</div></main>`,
  });
}

function articlePage(a) {
  const wall = a.is_free ? "" : `<div id="rest"><div class="wall"><h3>Keep reading with a membership</h3>
<p>$5 a month or $50 a year. Every piece in full, in your inbox and here.</p>
<a class="btn" href="/tribune/account?next=${encodeURIComponent("/tribune/" + a.slug)}">Subscribe</a>
<a class="btn alt" href="/tribune/account?next=${encodeURIComponent("/tribune/" + a.slug)}">Sign in</a></div></div>`;
  const script = a.is_free ? "" : `<script>${AUTH_JS.replace("__SB__", SB())}
(async()=>{if(!tok())return;const r=await api('/api/tribune/article?slug=${encodeURIComponent(a.slug)}');
if(r.body_html!==undefined){document.getElementById('rest').innerHTML=r.body_html}})();</script>`;
  return page({
    title: `${a.title} · The Substitution Tribune`,
    description: a.dek || "",
    url: articleUrl(a),
    ogImage: a.cover_url,
    body: `<main class="wrap"><article><div class="kick">${esc(a.series)}</div><h1>${esc(a.title)}</h1>
${a.dek ? `<p class="dek">${esc(a.dek)}</p>` : ""}<div class="meta">${esc(a.author)} · ${fmtDate(a.published_at)}</div>
${a.cover_url ? `<img class="cover" src="${esc(a.cover_url)}" alt="">${a.cover_credit ? `<div class="credit">${esc(a.cover_credit)}</div>` : ""}` : ""}
${cleanHtml(a.preview_html)}${wall}${sourcesHtml(a.sources)}</article></main>`,
    script,
  });
}

function accountPage() {
  return page({
    title: "Account · The Substitution Tribune",
    url: `${SITE_URL()}/tribune/account`,
    noindex: true,
    body: `<main class="wrap"><div class="kick">Membership</div><h1>Your Tribune</h1><div id="box"><p class="note">Loading…</p></div></main>`,
    script: `<script>${AUTH_JS.replace("__SB__", SB())}
const box=document.getElementById('box');const nq=new URLSearchParams(location.search).get('next');const next=/^\\/tribune\\/[a-z0-9-]+$/.test(nq||'')?nq:null;
const h=(s)=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
function signIn(){box.innerHTML='<p>Enter your email and we\\'ll send you a sign-in link. No password needed.</p>'+
'<form id="f"><input type="email" id="e" required placeholder="you@example.com" autocomplete="email"> <button class="btn">Send link</button></form><p class="note" id="m"></p>';
document.getElementById('f').onsubmit=async(ev)=>{ev.preventDefault();const email=document.getElementById('e').value;
const back=location.origin+'/tribune/account'+(next?'?next='+encodeURIComponent(next):'');
const r=await fetch(SB.url+'/auth/v1/otp?redirect_to='+encodeURIComponent(back),{method:'POST',headers:{apikey:SB.anon,'Content-Type':'application/json'},body:JSON.stringify({email,create_user:true})});
document.getElementById('m').textContent=r.ok?'Check your inbox for the link.':'That didn\\'t work. Please try again.'}}
async function go(plan){const r=await api('/api/tribune/checkout',{method:'POST',body:JSON.stringify({plan})});if(r.url)location=r.url;else alert(r.error||'Please try again.')}
async function portal(){const r=await api('/api/tribune/portal',{method:'POST'});if(r.url)location=r.url}
function out(){try{localStorage.removeItem('tribune_token')}catch(e){}location.reload()}
(async()=>{if(!tok())return signIn();const me=await api('/api/tribune/me');if(!me.email){out();return}
if(me.member){box.innerHTML='<p>Signed in as <strong>'+h(me.email)+'</strong>. Your membership is active.</p>'+
(next?'<p><a class="btn" href="'+next+'">Continue reading</a></p>':'<p><a class="btn" href="/tribune">Read the Tribune</a></p>')+
'<p><button class="btn alt" onclick="portal()">Manage billing</button> <button class="btn alt" onclick="out()">Sign out</button></p>'}
else{box.innerHTML='<p>Signed in as <strong>'+h(me.email)+'</strong>.</p><p>Choose a membership:</p>'+
'<p><button class="btn" onclick="go(\\'year\\')">$50 a year</button> <button class="btn alt" onclick="go(\\'month\\')">$5 a month</button></p>'+
'<p class="note">Cancel anytime. <button class="btn alt" onclick="out()">Sign out</button></p>'}})();</script>`,
  });
}

async function reviewPage(id, t) {
  const rows = await db(`tribune_articles?id=eq.${encodeURIComponent(id)}&select=*`);
  const a = rows?.[0];
  if (!a || !safeEqual(sha256(t), a.review_token_hash)) {
    return page({ title: "Review link not valid", noindex: true, body: `<main class="wrap"><h1>This review link isn't valid.</h1><p class="note">It may have been used already.</p></main>` });
  }
  const done = a.status !== "pending";
  return page({
    title: `Review: ${a.title}`,
    noindex: true,
    body: `<main class="wrap"><div class="kick">Editor review · ${esc(a.status)} · submitted by ${esc(a.submitted_by)}</div>
<h1>${esc(a.title)}</h1>${a.dek ? `<p class="dek">${esc(a.dek)}</p>` : ""}
${a.flags?.length || a.note_to_editor ? `<div class="wall" style="text-align:left"><strong>${a.flags?.length ? "Flagged: " + esc(a.flags.join(", ")) : "Note from Grok"}</strong>${a.note_to_editor ? `<p>${esc(a.note_to_editor)}</p>` : ""}</div>` : ""}
<p class="note">Series: ${esc(a.series)} · ${a.is_free ? "Free piece" : "Paid piece"} · ${a.publish_at ? "Publishes " + esc(new Date(a.publish_at).toLocaleString("en-US", { timeZone: "America/New_York" })) + " ET after approval" : "Publishes on approval"} · Slug: ${esc(a.slug)}</p>
${a.cover_url ? `<img class="cover" src="${esc(a.cover_url)}" alt=""><div class="credit">${esc(a.cover_credit || "No photo credit given")}</div>` : '<p class="note">No cover image.</p>'}
<article>${cleanHtml(a.preview_html)}<hr><p class="note">— paywall —</p>${cleanHtml(a.body_html)}${sourcesHtml(a.sources)}</article>
${done ? `<p class="note">Already ${esc(a.status)}.</p>` : `<div class="wall"><h3>Approve this piece?</h3>
<p class="note">Approving publishes it at substitution.app/tribune and emails it to subscribers.</p>
<textarea id="note" placeholder="Note for Grok (optional, sent back on reject)" style="width:100%;min-height:70px;margin:8px 0"></textarea>
<button class="btn" onclick="act('approve')">Approve and publish</button><button class="btn alt" onclick="act('reject')">Send back</button><p id="m" class="note"></p></div>`}
</main>`,
    script: done ? "" : `<script>async function act(action){const m=document.getElementById('m');m.textContent='Working…';
const r=await fetch('/api/tribune/review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:${JSON.stringify(a.id)},t:${JSON.stringify(t)},action,note:document.getElementById('note').value})}).then(r=>r.json());
m.textContent=r.ok?(action==='approve'?'Approved. '+(r.status==='scheduled'?'It will publish at the scheduled time.':'Published and sent.'):'Sent back.'):(r.error||'Something went wrong.')}</script>`,
  });
}

export default async (req) => {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/\/+$/, "").split("/").filter(Boolean); // ["tribune", ...]
  try {
    if (parts.length === 1) return frontPage(await publishedList());
    if (parts[1] === "account") return accountPage();
    if (parts[1] === "review" && parts[2]) return await reviewPage(parts[2], url.searchParams.get("t") || "");
    const a = await articleBySlug(parts[1]);
    if (!a) return page({ title: "Not found · The Substitution Tribune", noindex: true, body: `<main class="wrap"><h1>We couldn't find that piece.</h1><p><a href="/tribune">Back to the Tribune</a></p></main>` });
    return articlePage(a);
  } catch (err) {
    console.error(err);
    return page({ title: "The Substitution Tribune", noindex: true, body: `<main class="wrap"><h1>Something went wrong.</h1><p class="note">Please try again in a minute.</p></main>` });
  }
};

export const config = { path: ["/tribune", "/tribune/*"] };

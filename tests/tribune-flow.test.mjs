// End-to-end check of the Tribune with Supabase, Stripe and Resend faked. Run: node tests/tribune-flow.test.mjs
import crypto from "node:crypto";
const R=new URL("../netlify", import.meta.url).href;
Object.assign(process.env,{SUPABASE_URL:"https://sb.test",SUPABASE_SERVICE_ROLE_KEY:"svc",SUPABASE_ANON_KEY:"anon",TRIBUNE_SUBMIT_KEY:"grokkey",
 RESEND_API_KEY:"re",STRIPE_SECRET_KEY:"sk",TRIBUNE_PRICE_MONTHLY:"price_m",TRIBUNE_PRICE_ANNUAL:"price_y",TRIBUNE_STRIPE_WEBHOOK_SECRET:"whsec",STRIPE_TAX:"false"});
const T={tribune_articles:[],tribune_members:[],tribune_subscribers:[{email:"free@x.com",status:"active",unsubscribe_token:"u1"},{email:"paid@x.com",status:"active",unsubscribe_token:"u2"}]};
const sent=[];
function match(row,q){for(const[k,v]of q){if(["select","order","limit","on_conflict"].includes(k))continue;const[op,...r]=v.split(".");const val=r.join(".");
 if(op==="eq"&&String(row[k])!==val)return false;if(op==="is"&&val==="null"&&row[k]!=null)return false;if(op==="lte"&&!(row[k]<=val))return false;if(op==="gte"&&!(row[k]>=val))return false;}return true}
globalThis.fetch=async(url,init={})=>{const u=new URL(url);const m=init.method||"GET";const J=(o,s=200)=>new Response(JSON.stringify(o),{status:s});
 if(u.host==="sb.test"&&u.pathname==="/auth/v1/user"){const t=(init.headers.Authorization||"").split(" ")[1];return t==="tokpaid"?J({email:"paid@x.com",email_confirmed_at:"x"}):t==="tokfree"?J({email:"free@x.com",email_confirmed_at:"x"}):J({},401)}
 if(u.host==="sb.test"){const tb=u.pathname.split("/").pop();const q=[...u.searchParams];const rows=T[tb];const body=init.body?JSON.parse(init.body):null;
  if(m==="GET")return J(rows.filter(r=>match(r,q)));
  if(m==="POST"){const arr=Array.isArray(body)?body:[body];const out=[];for(const b of arr){const key=tb==="tribune_articles"?"slug":"email";const ex=rows.find(r=>r[key]===b[key]);
    if(ex){if((init.headers.Prefer||"").includes("merge"))Object.assign(ex,b);continue}const row={id:crypto.randomUUID(),status:tb==="tribune_articles"?"pending":"active",unsubscribe_token:"tok"+rows.length,...b};rows.push(row);out.push(row)}return J(out,201)}
  if(m==="PATCH"){const hit=rows.filter(r=>match(r,q));hit.forEach(r=>Object.assign(r,body));return J(hit)}}
 if(u.host==="api.resend.com"){const b=JSON.parse(init.body);(Array.isArray(b)?b:[b]).forEach(x=>sent.push(x));return J({id:"e"})}
 if(u.host==="api.stripe.com"){if(u.pathname==="/v1/checkout/sessions")return J({url:"https://checkout.stripe.test/s"});
  if(u.pathname.startsWith("/v1/subscriptions/"))return J({id:"sub_1",status:"active",current_period_end:Math.floor(Date.now()/1000)+86400*30,metadata:{source:"substitution-tribune",email:"paid@x.com"},customer:{id:"cus_1",email:"paid@x.com"},items:{data:[{price:{id:"price_y",recurring:{interval:"year"}}}]}});}
 throw new Error("unmocked "+url)};
const api=(await import(R+"/functions/tribune-api.mjs")).default, pages=(await import(R+"/functions/tribune-pages.mjs")).default, cron=(await import(R+"/functions/tribune-cron.mjs")).default;
const req=(p,o={})=>new Request("https://substitution.app"+p,o);const ok=(c,msg)=>{console.log((c?"PASS ":"FAIL ")+msg);if(!c)process.exitCode=1};
// 1 bad key
ok((await api(req("/api/tribune/submit",{method:"POST",body:"{}"}))).status===401,"submit without key is refused");
// 2 submit
let r=await api(req("/api/tribune/submit",{method:"POST",headers:{"x-tribune-key":"grokkey"},body:JSON.stringify({title:"When Should You Bench Your Best Player?",dek:"Foul trouble, by the numbers.",series:"Bench Notes",preview_html:"<p>Free part.</p><script>alert(1)</script>",body_html:"<p onclick='x()'>Paid part.</p>",sources:[{title:"Study",url:"https://example.org"}]})}));
const sub=await r.json();ok(sub.ok&&sub.status==="pending","Grok draft saved as pending: "+sub.slug);
ok(sent.length===1&&sent[0].to[0]==="info@substitution.app","editor gets the review email");
ok(!T.tribune_articles[0].preview_html.includes("<script")&&!T.tribune_articles[0].body_html.includes("onclick"),"scripts and handlers stripped");
// 3 not public yet
ok((await (await pages(req("/tribune"))).text()).includes("first issue is on its way"),"pending piece is not on the front page");
ok((await pages(req("/tribune/"+sub.slug))).status===200&&(await (await pages(req("/tribune/"+sub.slug))).text()).includes("couldn't find"),"pending piece has no public page");
// 4 review page with token
const link=sent[0].html.match(/href="([^"]+review[^"]+)"/)[1].replace(/&amp;/g,"&");const lp=new URL(link);
ok((await (await pages(req(lp.pathname+lp.search))).text()).includes("Approve and publish"),"review link shows the full draft");
ok((await (await pages(req(lp.pathname+"?t=wrong"))).text()).includes("isn't valid"),"wrong token refused");
// 5 approve
r=await api(req("/api/tribune/review",{method:"POST",body:JSON.stringify({id:sub.id,t:lp.searchParams.get("t"),action:"approve"})}));const ap=await r.json();
ok(ap.ok&&ap.status==="published","approve publishes");
const nl=sent.slice(1);ok(nl.length===2,"newsletter sent to 2 subscribers");
r=await api(req("/api/tribune/review",{method:"POST",body:JSON.stringify({id:sub.id,t:lp.searchParams.get("t"),action:"approve"})}));ok(r.status===403,"review link can't be used twice");
// 6 public page shows preview only
const html=await (await pages(req("/tribune/"+sub.slug))).text();ok(html.includes("Free part.")&&!html.includes("Paid part.")&&html.includes('og:title'),"public page: preview + og tags, no paid text");
// 7 paywall
ok((await api(req("/api/tribune/article?slug="+sub.slug))).status===401,"anonymous: no paid text");
ok((await api(req("/api/tribune/article?slug="+sub.slug,{headers:{authorization:"Bearer tokfree"}}))).status===403,"signed in, not a member: no paid text");
// 8 checkout + webhook
r=await api(req("/api/tribune/checkout",{method:"POST",headers:{authorization:"Bearer tokpaid"},body:JSON.stringify({plan:"year"})}));ok((await r.json()).url,"checkout session created");
const payload=JSON.stringify({type:"checkout.session.completed",data:{object:{metadata:{source:"substitution-tribune"},subscription:"sub_1"}}});const t=Math.floor(Date.now()/1000);
const sig="t="+t+",v1="+crypto.createHmac("sha256","whsec").update(t+"."+payload).digest("hex");
ok((await api(req("/api/tribune/stripe-webhook",{method:"POST",body:"{}",headers:{"stripe-signature":"t=1,v1=bad"}}))).status===400,"webhook with bad signature refused");
r=await api(req("/api/tribune/stripe-webhook",{method:"POST",body:payload,headers:{"stripe-signature":sig}}));ok((await r.json()).status==="active","webhook activates membership");
r=await api(req("/api/tribune/article?slug="+sub.slug,{headers:{authorization:"Bearer tokpaid"}}));const b=await r.json();ok(b.body_html&&b.body_html.includes("Paid part."),"member reads the paid part");
// 9 feed, unsubscribe, cron
ok((await (await api(req("/api/tribune/feed"))).text()).includes("<item><title>When Should"),"RSS feed lists the piece");
await api(req("/api/tribune/unsubscribe?e=free@x.com&t=u1"));ok(T.tribune_subscribers.find(s=>s.email==="free@x.com").status==="unsubscribed","unsubscribe works");
const before=sent.length;await cron();ok(sent.length===before,"cron doesn't re-send a published piece");

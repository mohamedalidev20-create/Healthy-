// Env: AI_PROVIDER=openai|gemini, AI_API_KEY, AI_MODEL, AI_BASE_URL
const hits=new Map(),crypto=require('crypto'),env=process.env;
const PLANS={free:{m:7,i:1},basic:{m:14,i:3,price:40,days:30},pro:{m:100,i:100,price:50,days:30},basicY:{m:14,i:3,price:400,days:365},proY:{m:100,i:100,price:500,days:365}};
const db=async(...c)=>{if(!env.UPSTASH_REDIS_REST_URL)return null; // no quota until Upstash is set
 const r=await fetch(env.UPSTASH_REDIS_REST_URL,{method:'POST',headers:{authorization:'Bearer '+env.UPSTASH_REDIS_REST_TOKEN},body:JSON.stringify(c)}),j=await r.json();if(j.error)throw Error(j.error);return j.result};
const wa=async text=>{const r=await fetch(`https://api.callmebot.com/whatsapp.php?phone=${env.OWNER_PHONE||'201096348075'}&apikey=${env.CALLMEBOT_KEY}&text=${encodeURIComponent(text)}`);const b=await r.text();if(!env.CALLMEBOT_KEY||!r.ok||/error|invalid/i.test(b))throw Error('wa')};
const sign=x=>crypto.createHmac('sha256',env.ADMIN_KEY).update(x).digest('hex');
async function other(req,res){
 const q={...req.query,...req.body},base='https://'+req.headers.host;
 if(q.do==='test')return res.status(200).json({server:true,AI_API_KEY:!!env.AI_API_KEY,AI_MODEL:!!env.AI_MODEL,UPSTASH:!!env.UPSTASH_REDIS_REST_URL});
 if(q.do==='activate'){const t=`${q.d}.${q.plan}`+'.'+q.id;if(!env.ADMIN_KEY||q.sig!==sign(t)||!PLANS[q.plan]?.days)return res.status(403).end();
  if(req.method==='GET')return res.setHeader('content-type','text/html; charset=utf-8').status(200).send('<meta name="viewport" content="width=device-width"><p>راجع التحويل في فودافون كاش الأول</p><form method="post"><button>تفعيل</button></form>');
  if(!await db('SET','used:'+q.id,1,'NX'))return res.status(409).send('used');
  await db('SET','p:'+q.d,q.plan,'EX',PLANS[q.plan].days*86400);return res.status(200).send('OK')}
 if(q.do==='cron'){if(!env.CRON_KEY||q.key!==env.CRON_KEY)return res.status(403).end();const push=require('web-push');push.setVapidDetails(base,env.VAPID_PUBLIC,env.VAPID_PRIVATE);
  for(const d of await db('SMEMBERS','subs')){const x=JSON.parse(await db('GET','s:'+d)||'null');if(!x)continue;const now=new Date(Date.now()-x.tz*60000),h=now.getUTCHours(),m=h*60+now.getUTCMinutes(),[a,b]=String(x.remM||'').split(':'),list=[];
   if(a&&Math.floor(m/15)===Math.floor((a*60+ +b)/15))list.push('سجّل وجبتك');if(x.water&&h>=10&&h<=22&&h%2===0&&now.getUTCMinutes()<15)list.push('وقت كوباية مية');
   for(const msg of list)try{await push.sendNotification(x.sub,msg)}catch(e){if(e.statusCode===410){await db('SREM','subs',d)}}}
  return res.status(200).send('OK')}
 const d=String(q.device||'');if(!/^[\w-]{16,64}$/.test(d))return res.status(400).json({});
 if(['pay','subscribe'].includes(q.action)&&!env.UPSTASH_REDIS_REST_URL)return res.status(503).json({});
 if(q.action==='status')return res.status(200).json({plan:await db('GET','p:'+d)||'free',vapid:env.VAPID_PUBLIC});
 if(q.action==='subscribe'){if(!String(q.sub?.endpoint).startsWith('https://')||JSON.stringify(q.sub).length>2000)return res.status(400).json({});await db('SET','s:'+d,JSON.stringify({sub:q.sub,remM:q.remM,water:!!q.water,tz:+q.tz||0}));await db('SADD','subs',d);return res.status(200).json({})}
 const phone=String(q.phone||''),text=String(q.text||'').slice(0,800);
 if(!/^01\d{9}$/.test(phone))return res.status(400).json({});
 if(await db('INCR','f:'+d)>6)return res.status(429).json({});await db('EXPIRE','f:'+d,3600);
 if(q.action==='pay'){const P=PLANS[q.plan];if(!P?.days)return res.status(400).json({});const id=crypto.randomUUID(),link=`${base}/api/chat?do=activate&d=${d}&plan=${q.plan}&id=${id}&sig=${sign(`${d}.${q.plan}.${id}`)}`;await wa(`طلب اشتراك ${q.plan} بـ${P.price}ج من ${phone}\nبعد ما تتأكد من التحويل فعّل:\n${link}`)}
 else if(q.action==='support')await wa(`دعم من ${phone}:\n${text}`);
 else if(q.action==='rate')await wa(`تقييم ${Math.min(5,Math.max(1,+q.stars||1))}/5 من ${phone}\n${text}`);
 else return res.status(400).json({});
 return res.status(200).json({})}

const RULES="You are HEALTHY's nutrition assistant. Answer simply and briefly in the user's language. Explain food; never diagnose or replace a professional. For severe allergic symptoms urge emergency care. Use supplied food data first and say whether it is Open Food Facts, user-entered or an estimate; your own figures are estimates. From a photo, identity, ingredients and weight are uncertain. Never encourage restrictive eating; if the user describes starving, purging or self-harm, respond with care, give no numbers or diet tips and urge them to tell a trusted person or doctor now.";
module.exports=async(req,res)=>{try{if(req.query?.do||req.body?.action)return await other(req,res)}catch(e){return res.status(502).json({})}
 if(req.method!=='POST')return res.status(405).end();
 const ip=String(req.headers['x-forwarded-for']||'').split(',')[0],now=Date.now(),h=(hits.get(ip)||[]).filter(x=>now-x<60000);
 if(h.length>=8)return res.status(429).end();hits.set(ip,[...h,now]);
 const{messages,data,adult,image}=req.body||{};
 if(!Array.isArray(messages)||!messages.length||messages.length>10||JSON.stringify(messages).length+String(data||'').length>30000||String(image||'').length>2e6)return res.status(400).end();
 const{AI_PROVIDER='openai',AI_API_KEY:key,AI_MODEL:model,AI_BASE_URL:base='https://api.groq.com/openai/v1'}=process.env;
 const gem=AI_PROVIDER==='gemini';
 if(!key||(!model&&!gem))return res.status(503).end();
 const sys=RULES+(adult===true?'':' The user may be under 18: no weight-loss advice, calorie targets, diets or body comments.');
 const m=messages.map(x=>({role:x.role==='assistant'?'assistant':'user',content:String(x.content)}));
 const last=m[m.length-1];if(data)last.content+='\n\n<food_data>\n'+data+'\n</food_data>';
 const dev=String(req.body.device||''),used=[];
 try{
  if(!/^[\w-]{16,64}$/.test(dev))return res.status(400).end();
  const lim=PLANS[await db('GET','p:'+dev)]||PLANS.free;
  for(const[k,max]of[['q:',lim.m],...(image?[['i:',lim.i]]:[])]){const c=await db('INCR',k+dev);used.push(k+dev);if(c===1)await db('EXPIRE',k+dev,18000);if(c>max){for(const u of used)await db('DECR',u);return res.status(402).end()}}
  const url=gem?`https://generativelanguage.googleapis.com/v1beta/models/${model||'gemini-3.8-flash'}:generateContent`:base+'/chat/completions';
  const body=gem?{system_instruction:{parts:[{text:sys}]},contents:m.map(x=>({role:x.role==='assistant'?'model':'user',parts:[{text:x.content},...(x===last&&image?[{inline_data:{mime_type:'image/jpeg',data:image.split(',')[1]}}]:[])]}))}
   :{model,messages:[{role:'system',content:sys},...m.map(x=>x===last&&image?{role:'user',content:[{type:'text',text:x.content},{type:'image_url',image_url:{url:image}}]}:x)]};
  const r=await fetch(url,{method:'POST',signal:AbortSignal.timeout(30000),headers:{'content-type':'application/json',...(gem?{'x-goog-api-key':key}:{authorization:'Bearer '+key})},body:JSON.stringify(body)});
  if(!r.ok)for(const u of used)await db('DECR',u);
  if(!r.ok)return res.status(r.status===429?429:502).end();
  const j=await r.json();let text=gem?j.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join(''):j.choices?.[0]?.message?.content;
  text=String(text||'').replace(/<think>[\s\S]*?<\/think>/g,'').trim();
  return text?res.status(200).json({text}):res.status(502).end();
 }catch(e){for(const u of used)await db('DECR',u).catch(()=>{});return res.status(502).end()}
}; 

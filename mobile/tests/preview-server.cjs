// Synthetic UI fixture only. This server never connects to the real database.
const http=require('node:http');
const pets=[{id:'preview-pet',name:'小猞猁',species:'lynx',is_hatched:true,growth_value:650,talent_grade:'A',bond:52}];
const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date());
const goals=[{id:'preview-goal',_id:'preview-goal',title:'每天读一点书',emoji:'📚',start_date:'2026-12-07',end_date:'2027-01-31',target_days:56,status:'active',progress:20}];
const tasks=[{id:'preview-task',goal_id:'preview-goal',date,start_time:'08:00',title:'阅读20分钟',completed:false,xp_reward:10,estimated_minutes:20},
  {id:'preview-task-2',goal_id:'preview-goal',date,start_time:'21:00',title:'整理今天的读书笔记',completed:false,xp_reward:10}];
const user={id:'preview-account',_id:'preview-account',openid:'preview-owner',role:'user',status:'active',nickname:'预览伙伴',username:'preview',level:3,total_xp:120,streak_days:5};
let pool=30,turns=[];
http.createServer(async(req,res)=>{
  const origin=req.headers.origin;
  if(['http://127.0.0.1:5173','http://127.0.0.1:5174'].includes(origin))res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization');
  res.setHeader('Content-Type','application/json; charset=utf-8');
  if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
  let raw='';for await(const chunk of req)raw+=chunk;
  const {action,data={}}=JSON.parse(raw||'{}');
  const chat=()=>({generation:1,pet:pets[0],turns,pending:null,
    settings:{revision:0,address:'你',tone:'warm',pace:'normal',lead:'visit',expression:'off'},
    growth:{status:'started',revision:1,spoken:true,habits:[]}});
  let value;
  if(action==='mobileLogin'){
    if(data.username!=='preview'||data.password!=='forest-preview'){res.writeHead(401);return res.end(JSON.stringify({code:-1,message:'预览账号或密码不正确'}));}
    value={token:'preview-only',user};
  }else if(req.headers.authorization!=='Bearer preview-only'){res.writeHead(401);return res.end(JSON.stringify({code:-1,message:'请重新登录'}));}
  else if(action==='mobileSession')value=user;
  else if(action==='getDashboard')value={user,activePet:pets[0],goals,todayGrowth:{xp:0,streakDays:5,totalTasks:2,completedTasks:0,completionRate:0},todayTasks:tasks,signedIn:false,todayEmotion:null};
  else if(action==='listGoals')value=goals;
  else if(action==='listTasks')value=tasks.filter(t=>!data.date||t.date===data.date);
  else if(action==='listTaskSchedules')value={success:true,rules:[],revision:0};
  else if(action==='getPlannerDraft')value={revision:0,draft:null};
  else if(action==='listApiKeys')value=[];
  else if(action==='listPets'||action==='petChatPets')value=pets;
  else if(action==='getGrowthPool')value={growth_pool:pool};
  else if(action==='taskCheckin'){tasks[0].completed=true;value={success:true};}
  else if(action==='allocatePoolOnce'){pool-=10;pets[0].growth_value+=10;value={success:true};}
  else if(action==='petChatGet')value=chat();
  else if(action==='petChatSend'){turns.push({id:data.request_id,messages:data.messages,replies:['我在呢。今天也一起慢慢来。']});value=chat();}
  else if(action==='createGoalOnce'){goals.push({_id:'preview-added',...data,status:'active',progress:0});value={success:true};}
  else value={success:true};
  res.end(JSON.stringify({code:0,data:value}));
}).listen(8812,'127.0.0.1',()=>console.log('Synthetic UI fixture listening on 8812'));

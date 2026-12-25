<script setup>
import { ref, computed, onMounted, nextTick } from 'vue';
import { call, session, saveSession } from './api';
import PetPortrait from './PetPortrait.vue';
const account = ref(session?.user || null), tab = ref('home'), busy = ref(false), loading = ref(false), error = ref(''), notice = ref('');
const username = ref(''), password = ref(''), dashboard = ref(null), goals = ref([]), tasks = ref([]), pets = ref([]), pool = ref(0);
const localDate = () => new Date(Date.now() + 28800000).toISOString().slice(0, 10);
const date = ref(localDate()), selectedPet = ref(''), chat = ref(null), input = ref(''), chatEnd = ref(null), composer = ref(''), goalTitle = ref(''), goalDays = ref(30), taskTitle = ref(''), taskGoal = ref('');
const tabs = [{ id:'home', icon:'⌂', name:'营地' },{ id:'goals',icon:'◎',name:'目标' },{ id:'pets',icon:'♧',name:'森林' },{ id:'ai',icon:'✧',name:'AI伙伴' },{ id:'mine',icon:'☰',name:'我的' }];
const currentPet = computed(() => pets.value.find(p => (p.id || p._id) === selectedPet.value) || pets.value[0]);
const chatPets = computed(() => pets.value.filter(p => p.is_hatched === true));
const title = computed(() => tabs.find(t => t.id === tab.value)?.name || '营地');
const homeTasks = computed(() => dashboard.value?.todayTasks || []);
const done = computed(() => homeTasks.value.filter(t => t.completed).length);
const turns = computed(() => (chat.value?.turns || []).flatMap(t => [
  ...(t.messages || []).map(text => ({ id: t.id+'u'+text, role:'user',text })),
  ...(t.replies || []).map(text => ({ id:t.id+'a'+text, role:'assistant',text })),
]));
function reset() { account.value=null; saveSession(null); dashboard.value=null; goals.value=[]; tasks.value=[]; pets.value=[]; chat.value=null; password.value=''; }
window.addEventListener('forest-session-expired', reset);
async function run(fn) {
  if (busy.value) return;
  busy.value=true; error.value=''; notice.value='';
  try { await fn(); } catch (e) { error.value = e.name === 'AbortError' ? '连接超时，请刷新查看结果后再试' : e.message || '操作失败，请重试'; }
  finally { busy.value=false; }
}
async function refresh() {
  if (!account.value) return;
  loading.value=true;
  try {
    const values = await Promise.allSettled([call('getDashboard'),call('listGoals'),call('listTasks',{date:date.value}),call('listPets'),call('getGrowthPool')]);
    const setters = [v=>{dashboard.value=v;},v=>{goals.value=v;},v=>{tasks.value=v;},v=>{pets.value=v;},v=>{pool.value=v.growth_pool || 0;}];
    values.forEach((v,i)=>{if(v.status==='fulfilled') setters[i](v.value);});
    const failed=values.find(v=>v.status==='rejected');
    if(failed) throw failed.reason;
  } finally { loading.value=false; }
}
async function login() {
  await run(async()=>{
    const result=await call('mobileLogin',{username:username.value.trim(),password:password.value});
    saveSession(result); account.value=result.user; password.value=''; await refresh();
  });
}
async function logout() { await run(async()=>{await call('mobileLogout'); reset();}); }
const id = () => crypto.randomUUID();
async function mutate(action, data) {
  const key='forest-mobile-pending:'+account.value.id+':'+action+':'+(data.pet_id || '');
  const payload=JSON.stringify(data);
  let pending;
  try { pending=JSON.parse(localStorage.getItem(key)); } catch {}
  if (!pending || pending.payload!==payload) pending={id:id(),payload};
  localStorage.setItem(key,JSON.stringify(pending));
  await call(action,{...data,request_id:pending.id});
  await refresh();
  localStorage.removeItem(key);
}
async function checkin(task) { await run(async()=>{await call('taskCheckin',{task_id:task.id}); await refresh(); notice.value='打卡完成，成长已同步';}); }
async function daily() { await run(async()=>{await call('dailyCheckin'); await refresh(); notice.value='今天也来森林报到了';}); }
async function saveGoal() {
  await run(async()=>{
    await mutate('createGoalOnce',{title:goalTitle.value.trim(),start_date:date.value,target_days:Number(goalDays.value),emoji:'🌱'});
    composer.value=''; goalTitle.value=''; notice.value='目标已创建';
  });
}
async function saveTask() {
  await run(async()=>{
    await mutate('createTaskOnce',{title:taskTitle.value.trim(),goal_id:taskGoal.value,date:date.value,estimated_minutes:20,xp_reward:10});
    composer.value=''; taskTitle.value=''; notice.value='任务已添加';
  });
}
async function feed(pet) { await run(async()=>{await mutate('allocatePoolOnce',{pet_id:pet.id||pet._id,amount:10}); notice.value='泉水已灌注';}); }
async function openChat(pet) {
  await run(async()=>{
    selectedPet.value=pet.id||pet._id; tab.value='ai'; chat.value=null;
    chat.value=await call('petChatGet',{pet_id:selectedPet.value}); await scrollChat();
  });
}
async function scrollChat() { await nextTick(); chatEnd.value?.scrollIntoView({behavior:'smooth',block:'end'}); }
async function send() {
  if (!input.value.trim() || !chat.value || chat.value.pending) return;
  const text=input.value.trim();
  await run(async()=>{
    const request_id=id();
    try {
      chat.value=await call('petChatSend',{pet_id:selectedPet.value,generation:chat.value.generation,request_id,messages:[text],with_facts:true});
      input.value=''; await scrollChat();
    } catch(e) {
      try {chat.value=await call('petChatGet',{pet_id:selectedPet.value,request_id});} catch {}
      throw e;
    }
  });
}
async function recoverChat() { await run(async()=>{chat.value=await call('petChatGet',{pet_id:selectedPet.value});await scrollChat();}); }
async function clearFailed() { await run(async()=>{chat.value=await call('petChatChange',{pet_id:selectedPet.value,generation:chat.value.generation,action:'discard',request_id:chat.value.pending.id});}); }
const stage = p => !p.is_hatched ? '宠物蛋' : Number(p.growth_value)>=1200?'完美期':Number(p.growth_value)>=600?'成年期':Number(p.growth_value)>=300?'少年期':'幼年期';
onMounted(()=>{if(account.value) run(refresh);});
</script>
<template>
  <main v-if="!account" class="login-shell">
    <div class="login-forest" aria-hidden="true">♧</div><p class="eyebrow">每天一点点，长成自己的森林</p><h1>AI自律森林</h1><p class="muted">用原来的账号，继续和伙伴一起成长</p>
    <form class="login-card" @submit.prevent="login">
      <label>账号<input v-model="username" autocomplete="username" placeholder="小程序里使用的用户名" required maxlength="80"></label>
      <label>密码<input v-model="password" type="password" autocomplete="current-password" placeholder="原账号密码" required maxlength="1024"></label>
      <p v-if="error" role="alert" class="error">{{error}}</p><button class="primary" :disabled="busy">{{busy?'正在连接森林…':'回到森林'}}</button>
    </form><small class="muted">安卓体验版 · 继续使用原有数据</small>
  </main>
  <div v-else class="app-shell">
    <header><div><p class="eyebrow">AI 自律森林</p><h1>{{title}}</h1></div><button class="icon-button" aria-label="刷新数据" :disabled="busy||loading" @click="run(refresh)">{{loading?'…':'↻'}}</button></header>
    <div v-if="error" role="alert" class="banner error">{{error}}<button aria-label="关闭提示" @click="error=''">×</button></div>
    <div v-if="notice" role="status" class="banner success">{{notice}}<button aria-label="关闭提示" @click="notice=''">×</button></div>
    <section v-if="tab==='home'" class="page">
      <article class="welcome-card"><p>你好，{{dashboard?.user?.nickname || account.nickname}}</p><h2>今天，也为自己长一片叶子。</h2><div class="welcome-bottom"><span>已坚持 {{dashboard?.todayGrowth?.streakDays || 0}} 天</span><button :disabled="busy||!dashboard||dashboard.signedIn" @click="daily">{{dashboard?.signedIn?'今日已签到':'每日签到 +10'}}</button></div></article>
      <article v-if="pets[0]" class="camp-pet" @click="tab='pets'"><PetPortrait :pet="pets[0]"/><div><small>在森林等你</small><h2>{{pets[0].name || '森林伙伴'}}</h2><p class="muted">{{stage(pets[0])}} · 成长 {{pets[0].growth_value || 0}}</p></div></article>
      <div class="section-heading"><h2>今日任务</h2><span>{{done}} / {{homeTasks.length}} 完成</span></div>
      <div class="progress"><i :style="{width:(homeTasks.length?done/homeTasks.length*100:0)+'%'}"></i></div>
      <p v-if="!homeTasks.length" class="empty">今天还没有任务。去目标页，为今天安排一件小事。</p>
      <article v-for="task in homeTasks" :key="task.id" class="task-card"><button class="check" :class="{checked:task.completed}" :disabled="busy||task.completed" :aria-label="'完成'+task.title" @click="checkin(task)">{{task.completed?'✓':''}}</button><div><b :class="{completed:task.completed}">{{task.title}}</b><small>成长 +{{task.xp_reward || 0}}</small></div></article>
    </section>
    <section v-else-if="tab==='goals'" class="page">
      <div class="section-heading"><h2>我的目标</h2><button class="small-button" @click="composer='goal'">＋ 新目标</button></div>
      <div class="goal-grid"><article v-for="goal in goals" :key="goal._id||goal.id" class="goal-card"><span class="goal-emoji">{{goal.emoji || '🌱'}}</span><h3>{{goal.title}}</h3><p>{{goal.start_date}} — {{goal.end_date}}</p><div class="progress"><i :style="{width:Math.min(100,goal.progress||0)+'%'}"></i></div><small>{{goal.status==='active'?'进行中':goal.status==='completed'?'已完成':'已结束'}} · {{goal.progress||0}}%</small><button v-if="goal.status==='active'" class="text-button" @click="taskGoal=goal._id||goal.id;composer='task'">添加任务 ＋</button></article></div>
      <p v-if="!goals.length" class="empty">从一个小目标开始。</p>
      <div class="section-heading"><h2>每日任务</h2><input v-model="date" aria-label="任务日期" type="date" @change="run(refresh)"></div>
      <p v-if="!tasks.length" class="empty">这一天没有任务。</p>
      <article v-for="task in tasks" :key="task.id" class="task-card"><button class="check" :class="{checked:task.completed}" :disabled="busy||task.completed" :aria-label="'完成'+task.title" @click="checkin(task)">{{task.completed?'✓':''}}</button><div><b>{{task.title}}</b><small>{{task.estimated_minutes || 20}} 分钟 · +{{task.xp_reward || 0}} 成长</small></div></article>
    </section>
    <section v-else-if="tab==='pets'" class="page">
      <article class="pool-card"><span>成长泉水</span><b>{{pool}}</b><small>任务和签到积攒的成长，可以灌注给伙伴</small></article>
      <p v-if="!pets.length" class="empty">森林还没有伙伴，先在小程序里领取你的第一颗蛋。</p>
      <article v-for="pet in pets" :key="pet.id||pet._id" class="pet-card"><PetPortrait :pet="pet"/><h2>{{pet.name||'森林伙伴'}}</h2><p>{{stage(pet)}} · {{pet.talent_grade || 'F'}}级天赋</p><small class="muted">成长 {{pet.growth_value || 0}} · 羁绊 {{pet.bond || 0}}</small><div class="pet-actions"><button class="secondary" :disabled="busy||pool<10" @click="feed(pet)">灌注 10 泉水</button><button v-if="pet.is_hatched" class="primary" :disabled="busy" @click="openChat(pet)">和它聊聊</button></div></article>
    </section>
    <section v-else-if="tab==='ai'" class="page ai-page">
      <template v-if="!chat"><div class="section-heading"><h2>宠物伙伴</h2><span>接着上次的话题</span></div><p class="muted">选择一位伙伴，原来的聊天会在这里继续。</p><button v-for="pet in chatPets" :key="pet.id||pet._id" class="chat-pet-card" :disabled="busy" @click="openChat(pet)"><PetPortrait :pet="pet"/><div><h3>{{pet.name}}</h3><p>去它身边坐一会儿 →</p></div></button><p v-if="!chatPets.length" class="empty">宠物孵化后，就可以在这里聊天了。</p></template>
      <template v-else><div class="chat-heading"><button class="text-button" :disabled="busy" @click="chat=null">‹ 换位伙伴</button><b>{{chat.pet?.name}}</b><button class="text-button" :disabled="busy" @click="recoverChat">刷新</button></div><div class="chat-hero"><PetPortrait :pet="currentPet || chat.pet"/><p>和{{chat.pet?.name}}的森林时光</p></div>
        <p v-if="!turns.length" class="empty">想聊什么都可以，从一句问候开始。</p>
        <div v-for="message in turns" :key="message.id" :class="['bubble-row',message.role]"><p class="bubble">{{message.text}}</p></div>
        <div v-if="chat.pending" class="pending"><p>{{chat.pending.status==='failed'?'上次的消息没有完成，可以保留输入后重新发送。':'伙伴正在想怎么回答，稍后刷新查看。'}}</p><button :disabled="busy" @click="recoverChat">查看结果</button><button v-if="chat.pending.status==='failed'" :disabled="busy" @click="clearFailed">结束这次发送</button></div><div ref="chatEnd"></div>
        <form class="chat-composer" @submit.prevent="send"><textarea v-model="input" placeholder="和伙伴说点什么…" aria-label="聊天消息" maxlength="320" rows="2"></textarea><button class="primary" :disabled="busy||!input.trim()||!!chat.pending">{{busy?'…':'发送'}}</button></form>
      </template>
    </section>
    <section v-else class="page"><article class="profile-card"><div class="avatar">🌲</div><h2>{{dashboard?.user?.nickname || account.nickname}}</h2><p>{{account.username}}</p><div class="profile-stats"><div><b>{{dashboard?.user?.level || account.level || 1}}</b><small>等级</small></div><div><b>{{dashboard?.user?.total_xp || 0}}</b><small>累计成长</small></div><div><b>{{pets.length}}</b><small>森林伙伴</small></div></div></article><article class="card"><h3>安卓基础体验版</h3><p class="muted">账号、目标、任务、宠物和聊天与原小程序共用数据。完成任务后，两边都会同步更新。</p><p class="muted">首次体验范围：签到、目标与每日任务、打卡、泉水灌注、宠物聊天。</p></article><button class="secondary full" :disabled="busy" @click="logout">退出登录</button></section>
    <nav aria-label="主导航"><button v-for="item in tabs" :key="item.id" :class="{active:tab===item.id}" @click="tab=item.id"><span>{{item.icon}}</span>{{item.name}}</button></nav>
    <div v-if="composer" class="modal-backdrop" @click.self="!busy&&(composer='')"><form class="modal" @submit.prevent="composer==='goal'?saveGoal():saveTask()"><div class="section-heading"><h2>{{composer==='goal'?'种下新目标':'添加每日任务'}}</h2><button type="button" :disabled="busy" @click="composer=''">×</button></div><template v-if="composer==='goal'"><label>目标名称<input v-model="goalTitle" required maxlength="80" placeholder="例如：每天读一点书"></label><label>坚持天数<input v-model="goalDays" required type="number" min="1" max="366"></label></template><template v-else><label>任务内容<input v-model="taskTitle" required maxlength="120" placeholder="例如：阅读 20 分钟"></label><label>任务日期<input v-model="date" type="date" required></label></template><p v-if="error" class="error">{{error}}</p><button class="primary full" :disabled="busy">{{busy?'正在保存…':'保存'}}</button></form></div>
  </div>
</template>

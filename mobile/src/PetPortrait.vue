<script setup>
import { computed } from 'vue';
import rigs from './generated/rigs.json';
import rarity from './generated/rarity.json';
import './generated/portrait.css';
const props = defineProps({ pet: { type: Object, required: true } });
const form = computed(() => {
  const n = Number(props.pet.growth_value || 0);
  return n >= 1200 ? 'perfect' : n >= 600 ? 'adult' : n >= 300 ? 'youth' : 'baby';
});
const egg = computed(() => props.pet.is_hatched !== true);
const rig = computed(() => props.pet.species==='lynx' ? {} : rigs[props.pet.species]?.[form.value]);
const art = computed(() => '/pet-art/' + props.pet.species + '/');
const color = computed(() => {
  const effect = rarity[props.pet.rarity]?.colorLayer;
  return effect?.enabled ? `filter:hue-rotate(${effect.hueRotate}deg) saturate(${1+effect.saturate/100})` : '';
});
const theme = computed(() => {
  const pet = props.pet, id=pet._id || pet.id;
  if (pet.talent_grade !== 'S' || !id) return 'base';
  let hash=2166136261;
  for (let i=0;i<String(id).length;i++) hash=Math.imul(hash ^ String(id).charCodeAt(i),16777619);
  return ['dew','orbit','lantern'][(hash>>>0)%3];
});
const style = text => String(text || '').replace(/(-?[\d.]+)rpx/g, (_, n) => Number(n) / 2 + 'px');
</script>
<template>
  <div v-if="egg" class="egg-art" role="img" aria-label="等待孵化的宠物蛋">🥚</div>
  <div v-else-if="rig" :class="['lynx-scene','lynx-active','lynx-form-'+form,pet.species==='lynx'?'':'portrait-generic']" role="img" :aria-label="pet.name || '森林伙伴'">
    <div class="lynx-shadow"></div>
    <div v-if="pet.species==='lynx'||rig.tail" class="lynx-tail-pivot" :style="style(rig.tail)"><img class="lynx-tail" :src="art+'tail.png'" :style="color" alt=""></div>
    <div class="lynx-rig">
      <img v-if="pet.species==='lynx'" class="lynx-ear-tips" :src="art+form+'/ear-tips.png'" :style="color" alt="">
      <img class="lynx-body" :src="art+form+'/body.png'" :style="style(rig.body)+color" alt="">
      <img class="lynx-blink" :src="art+form+'/blink.png'" :style="style(rig.blink)+color" alt="">
      <div v-if="theme!=='base'" :class="['lynx-ornament','lynx-ornament-'+theme]" :style="style(rig.ornament)"><img class="lynx-ornament-art" :src="'/pet-art/'+theme+'.png'" alt=""><div class="lynx-accent"></div></div>
    </div>
  </div>
  <div v-else class="egg-art" role="img" :aria-label="pet.name">🌱</div>
</template>
<style>
.lynx-rig .lynx-body { z-index:1; transform:translateZ(0); }
.lynx-rig .lynx-ear-tips,.lynx-rig .lynx-blink { z-index:2; }
.lynx-rig .lynx-ornament { z-index:3; }
</style>

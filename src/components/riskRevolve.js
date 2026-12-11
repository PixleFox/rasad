export function startRiskRevolve(dialog){
const motion=matchMedia('(prefers-reduced-motion: reduce)');
const chart=dialog.querySelector('.pie-morph');
const source=dialog.querySelector('#morph-source');
const ring=dialog.querySelector('#logo-complete-ring');
const halves=[...ring.querySelectorAll('circle')];
const slices=[...chart.querySelectorAll('.slice')];
const badges=[...chart.querySelectorAll('.allocation-badge')];
const examples=[['۱۰','۲۰','۳۰','۴۰','۵۰'],['۵۰','۳۰','۱۰','۲۰','۴۰'],['۲۰','۴۰','۵۰','۳۰','۱۰'],['۴۰','۱۰','۲۰','۵۰','۳۰']];
const clamp=x=>Math.max(0,Math.min(1,x)), ease=x=>x*x*(3-2*x);
const BEGIN_REVOLUTION=410, END_REVOLUTION=3510, RING_COMPLETE=3910, END_CHART=4250;
if(!motion.matches)chart.dataset.morph='intro';
let morphRun=0;
function settled(){
 chart.dataset.morph='blend';source.style.opacity='0';ring.style.opacity='0';
 slices.forEach(n=>n.style.opacity='1');
 badges.forEach(n=>{n.style.opacity='1';n.querySelector('text').textContent='؟٪'});
}
function logoMorph(){
 const run=++morphRun;
 if(motion.matches){settled();return}
 chart.dataset.morph='intro';
 source.style.opacity='0';ring.style.opacity='0';
 slices.forEach(n=>n.style.opacity='0');
 badges.forEach(n=>{n.style.opacity='0';n.querySelector('text').textContent='؟٪'});
 const t0=performance.now();
 function frame(now){
  if(run!==morphRun||!dialog.open)return;
  if(motion.matches){settled();return;}
  const t=now-t0;
  const turn=clamp((t-BEGIN_REVOLUTION)/(END_REVOLUTION-BEGIN_REVOLUTION));
  const speed=turn-Math.sin(2*Math.PI*turn)*.10;
  source.setAttribute('transform','rotate('+(360*speed).toFixed(3)+' 118 96)');
  const arrive=ease(clamp((t-350)/180));
  const fade=ease(clamp((t-END_REVOLUTION)/330));
  source.style.opacity=String(arrive*(1-fade));
  const trace=ease(clamp((t-END_REVOLUTION)/(RING_COMPLETE-END_REVOLUTION)));
  const chartIn=ease(clamp((t-(RING_COMPLETE+70))/(END_CHART-RING_COMPLETE-70)));
  halves.forEach(n=>n.setAttribute('stroke-dasharray',(trace*50.05).toFixed(3)+' 100'));
  ring.style.opacity=String((trace>0?1:0)*(1-chartIn));
  if(t>=RING_COMPLETE+70)chart.dataset.morph='blend';
  slices.forEach(n=>n.style.opacity=String(chartIn));
  badges.forEach((badge,i)=>{
   const age=t-END_CHART-[0,70,145,220][i], rise=ease(clamp(age/235)), stage=Math.min(5,Math.floor(Math.max(0,age)/750));
   badge.style.opacity=String(rise);
   badge.setAttribute('transform','translate(0,'+(1-rise)*6+')');
   badge.querySelector('text').textContent=stage===5?'؟٪':examples[i][stage]+'٪';
  });
  if(t<8350)animationId=requestAnimationFrame(frame);
 }
 let animationId=requestAnimationFrame(frame);
 return ()=>{++morphRun;cancelAnimationFrame(animationId)};
}
return logoMorph();
}

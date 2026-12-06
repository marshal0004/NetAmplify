/* NetAmplify bg helper: no dependencies. Load once, after the .nx-bg element exists (use "defer"). */
(function(){
  var el=document.querySelector('.nx-bg'); if(!el) return;
  var HEAVY=['vortex-disc','warp-tunnel','light-streams'], LIGHT_FALLBACK='neon-waves';
  var n=navigator, c=n.connection||{};
  var off=matchMedia('(prefers-reduced-motion: reduce)').matches||c.saveData||(n.deviceMemory&&n.deviceMemory<=2);
  function apply(){
    if(off) el.setAttribute('data-off','1'); else el.removeAttribute('data-off');
    var b=el.getAttribute('data-want')||el.getAttribute('data-bg');
    el.setAttribute('data-want',b);
    el.setAttribute('data-bg',(innerWidth<700&&HEAVY.indexOf(b)>-1)?LIGHT_FALLBACK:b);
  }
  window.NXBG={set:function(o){var d=document.documentElement;
    if(o.accent)d.setAttribute('data-accent',o.accent);
    if(o.theme)d.setAttribute('data-theme',o.theme);
    if(o.bg)el.setAttribute('data-want',o.bg);
    apply();}};
  addEventListener('resize',function(){clearTimeout(apply.t);apply.t=setTimeout(apply,200)});
  apply();
})();

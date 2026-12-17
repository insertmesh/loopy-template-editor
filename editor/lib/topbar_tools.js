/* top bar (PL-18): the "Tools ▾" menu. Buttons that other files add to the top bar call teToolsAdd(button, rank); the menu keeps them in rank order. */
(function(){
  const T = document.getElementById("tools"), B = document.getElementById("toolsbtn"), M = document.getElementById("toolsmenu");
  if (!T || !B || !M) return;
  const items = () => [...M.querySelectorAll("button")];
  function close(back){ T.classList.remove("open"); B.setAttribute("aria-expanded", "false"); if (back) B.focus(); }
  function open(focusFirst){ T.classList.add("open"); B.setAttribute("aria-expanded", "true"); if (focusFirst){ const a = items()[0]; if (a) a.focus(); } }
  window.teToolsAdd = function(btn, rank){
    btn.dataset.rank = rank;
    const after = items().find(x => Number(x.dataset.rank) > rank);
    if (after) M.insertBefore(btn, after); else M.appendChild(btn);
    return btn;
  };
  items().forEach((b, i) => { if (!b.dataset.rank) b.dataset.rank = 40 + i; });
  B.setAttribute("aria-haspopup", "true"); B.setAttribute("aria-expanded", "false");
  B.onclick = ev => { ev.stopPropagation(); if (T.classList.contains("open")) close(false); else open(false); };
  B.addEventListener("keydown", ev => { if (ev.key == "ArrowDown"){ ev.preventDefault(); open(true); } });
  M.addEventListener("click", () => close(false));
  M.addEventListener("keydown", ev => {
    const L = items(), i = L.indexOf(document.activeElement);
    if (ev.key == "ArrowDown"){ ev.preventDefault(); L[(i + 1) % L.length].focus(); }
    else if (ev.key == "ArrowUp"){ ev.preventDefault(); L[(i - 1 + L.length) % L.length].focus(); }
    else if (ev.key == "Home"){ ev.preventDefault(); L[0].focus(); }
    else if (ev.key == "End"){ ev.preventDefault(); L[L.length - 1].focus(); }
  });
  document.addEventListener("mousedown", ev => { if (!T.contains(ev.target)) close(false); }, true);
  document.addEventListener("keydown", ev => { if (ev.key == "Escape" && T.classList.contains("open")){ ev.preventDefault(); ev.stopPropagation(); close(true); } }, true);
  T.addEventListener("focusout", ev => { if (ev.relatedTarget && !T.contains(ev.relatedTarget)) close(false); });
})();

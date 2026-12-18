(() => {
  const LEVELS = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic"];
  const COLORS = {Common:"#e9eff5", Uncommon:"#50d09a", Rare:"#46b8ff", Epic:"#d974ec", Legendary:"#ffc94c", Mythic:"#ff596b"};
  const STAR_COUNT = {Common:1, Uncommon:2, Rare:3, Epic:4, Legendary:5, Mythic:6};
  const ART_POSITIONS = ["0% 0%", "50% 0%", "100% 0%", "0% 100%", "50% 100%", "100% 100%"];
  const screens = [...document.querySelectorAll(".screen")];
  const pinInputs = [...document.querySelectorAll(".pin-digit")];
  const pinForm = document.getElementById("pinForm");
  const pinError = document.getElementById("pinError");
  const soundToggle = document.getElementById("soundToggle");
  const helpDialog = document.getElementById("helpDialog");
  const toast = document.getElementById("toast");
  let currentPack = null;
  let currentIndex = 0;
  let soundOn = false;
  let audioContext = null;
  let toastTimer = 0;
  let pointerStart = null;

  document.getElementById("tierLegend").innerHTML = LEVELS.map(level =>
    `<span class="legend-item" style="--tier:${COLORS[level]}"><i class="legend-gem"></i><b>${level}</b></span>`
  ).join("");

  function showScreen(id) {
    screens.forEach(screen => {
      const active = screen.id === id;
      screen.hidden = !active;
      screen.classList.toggle("screen--active", active);
    });
    document.getElementById("appFooter").hidden = id === "collectionScreen";
    window.scrollTo({top:0,behavior:"smooth"});
  }

  function say(message) {
    toast.textContent = message;
    toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 2600);
  }

  function bytesToHex(bytes) {
    return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2,"0")).join("");
  }

  function fromBase64(value) {
    const binary = atob(value);
    return Uint8Array.from(binary, char => char.charCodeAt(0));
  }

  async function derivePinBits(pin, sealed) {
    const encoder = new TextEncoder();
    const material = await crypto.subtle.importKey("raw", encoder.encode(pin), "PBKDF2", false, ["deriveBits"]);
    return crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:fromBase64(sealed.salt),iterations:sealed.iterations},material,256);
  }

  async function createLookupToken(bits) {
    const encoder = new TextEncoder();
    const suffix = encoder.encode("pek-tugasan-2025-index-v1");
    const source = new Uint8Array(bits.byteLength + suffix.byteLength);
    source.set(new Uint8Array(bits),0);
    source.set(suffix,bits.byteLength);
    return bytesToHex(await crypto.subtle.digest("SHA-256",source));
  }

  async function openPack(pin) {
    const sealed = window.SEALED_PACKS;
    if (!sealed || !sealed.salt || !Array.isArray(sealed.records) || sealed.records.length === 0) {
      throw new Error("Belum siap");
    }
    const bits = await derivePinBits(pin,sealed);
    const token = await createLookupToken(bits);
    const matches = sealed.records.filter(record => record.token === token);
    if (matches.length !== 1) throw new Error("PIN tidak sah");
    const record = matches[0];
    const key = await crypto.subtle.importKey("raw",bits,{name:"AES-GCM"},false,["decrypt"]);
    const plaintext = await crypto.subtle.decrypt({name:"AES-GCM",iv:fromBase64(record.nonce)},key,fromBase64(record.ciphertext));
    const pack = JSON.parse(new TextDecoder().decode(plaintext));
    if (!pack || !pack.name || !Array.isArray(pack.cards)) throw new Error("Pek tidak lengkap");
    return pack;
  }

  pinInputs.forEach((input,index) => {
    input.addEventListener("input",() => {
      input.value = input.value.replace(/\D/g,"").slice(-1);
      if (input.value && pinInputs[index+1]) pinInputs[index+1].focus();
      if (pinInputs.every(box => box.value)) pinForm.requestSubmit();
    });
    input.addEventListener("keydown",event => {
      if (event.key === "Backspace" && !input.value && pinInputs[index-1]) pinInputs[index-1].focus();
      if (event.key === "ArrowLeft" && pinInputs[index-1]) pinInputs[index-1].focus();
      if (event.key === "ArrowRight" && pinInputs[index+1]) pinInputs[index+1].focus();
    });
    input.addEventListener("paste",event => {
      const pasted = (event.clipboardData?.getData("text") || "").replace(/\D/g,"").slice(0,4);
      if (!pasted) return;
      event.preventDefault();
      pasted.split("").forEach((digit,i) => { if (pinInputs[i]) pinInputs[i].value=digit; });
      pinInputs[Math.min(pasted.length,3)].focus();
      if (pasted.length===4) pinForm.requestSubmit();
    });
  });

  pinForm.addEventListener("submit",async event => {
    event.preventDefault();
    const pin = pinInputs.map(input => input.value).join("");
    if (!/^\d{4}$/.test(pin)) {
      pinError.textContent = "Masukkan keempat-empat digit PIN.";
      pinInputs.find(input => !input.value)?.focus();
      return;
    }
    const button = pinForm.querySelector("button[type=submit]");
    button.disabled = true;
    button.textContent = "Membuka pek…";
    pinError.textContent = "";
    try {
      currentPack = await openPack(pin);
      currentIndex = 0;
      document.querySelectorAll(".teacher-name").forEach(el => el.textContent=currentPack.name);
      document.getElementById("packCount").textContent = `${currentPack.cards.length} kad tugasan menanti`;
      document.getElementById("packCount").dataset.count = currentPack.cards.length;
      playTone("Uncommon");
      showScreen("packScreen");
    } catch (error) {
      pinError.textContent = error.message === "Belum siap" ? "Pek belum disediakan oleh pentadbir." : "PIN tidak sepadan. Cuba semula.";
      document.getElementById("loginScreen").classList.add("screen--shake");
      setTimeout(() => document.getElementById("loginScreen").classList.remove("screen--shake"),500);
      pinInputs.forEach(input => input.value="");
      pinInputs[0].focus();
    } finally {
      button.disabled = false;
      button.innerHTML = '<span class="button-lock">⌑</span> Buka pek saya';
    }
  });

  const packStage = document.getElementById("tearPack");
  function tear() {
    if (!currentPack) return;
    if (packStage.classList.contains("is-torn")) return;
    packStage.classList.add("is-torn");
    document.getElementById("tearButton").disabled = true;
    playTone("Rare");
    setTimeout(() => {
      showScreen("cardScreen");
      renderCard(0,true);
    },650);
  }
  packStage.addEventListener("click",tear);
  document.getElementById("tearButton").addEventListener("click",tear);
  packStage.addEventListener("pointerdown",event => { pointerStart={x:event.clientX,y:event.clientY}; });
  packStage.addEventListener("pointerup",event => {
    if (!pointerStart) return;
    const distance=Math.abs(event.clientX-pointerStart.x)+Math.abs(event.clientY-pointerStart.y);
    if (distance>70) tear();
    pointerStart=null;
  });

  const levelHeading = document.getElementById("rarityHeading");
  const taskCard = document.getElementById("taskCard");
  const cardBack = document.getElementById("cardBack");
  const cardStage = document.getElementById("cardStage");
  function el(tag,classes,text) {
    const node=document.createElement(tag);
    if(classes) node.className=classes;
    if(text!==undefined) node.textContent=text;
    return node;
  }
  function renderCard(index,first=false) {
    const card=currentPack.cards[index];
    if(!card) return;
    currentIndex=index;
    const color=COLORS[card.level]||COLORS.Common;
    document.documentElement.style.setProperty("--tier",color);
    document.getElementById("cardCounter").textContent=`KAD ${String(index+1).padStart(2,"0")} / ${String(currentPack.cards.length).padStart(2,"0")}`;
    levelHeading.textContent=card.level;
    taskCard.className="task-card";
    taskCard.replaceChildren();
    taskCard.append(el("span","card-inner-border"));
    const meta=el("div","card-meta");
    meta.append(el("span","card-tier",card.level));
    meta.append(el("span","role-chip",card.role||"TUGASAN SEKOLAH"));
    meta.append(el("span","card-stars","★".repeat(STAR_COUNT[card.level]||1)));
    taskCard.append(meta);
    taskCard.append(el("h3","card-title",card.title));
    const art=el("div","card-art");
    const pos=ART_POSITIONS[Math.max(0,Math.min(ART_POSITIONS.length-1,Number(card.art)||0))];
    art.style.setProperty("--art-x",pos.split(" ")[0]); art.style.setProperty("--art-y",pos.split(" ")[1]);
    art.setAttribute("role","img"); art.setAttribute("aria-label",`Ilustrasi ${card.field||"tugasan guru"}`);
    taskCard.append(art);
    taskCard.append(el("div","card-field",card.field||"PENGURUSAN SEKOLAH"));
    taskCard.append(el("p","card-description",card.description||"Melaksanakan tugasan yang diamanahkan mengikut Buku Pengurusan 2025."));
    taskCard.append(el("div","card-divider"));
    const foot=el("div","card-foot");
    const school=el("span","card-school"); school.append(el("span","school-crest"),el("b","","SMK Convent Klang"));
    foot.append(school,el("span","card-edition","Edisi 2025"));
    taskCard.append(foot);
    cardBack.classList.remove("is-gone");
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        taskCard.classList.add("is-visible");
        setTimeout(() => cardBack.classList.add("is-gone"),120);
      });
    });
    makeParticles(card.level);
    playTone(card.level);
    document.getElementById("nextCard").innerHTML = index===currentPack.cards.length-1 ? 'Buka koleksi <span>✦</span>' : 'Kad seterusnya <span>→</span>';
  }
  function makeParticles(level) {
    const holder=document.getElementById("cardParticles"); holder.replaceChildren();
    const count={Common:0,Uncommon:5,Rare:10,Epic:18,Legendary:30,Mythic:42}[level]||0;
    for(let i=0;i<count;i++){
      const p=el("i",`particle ${i%4===0?"particle--star":""}`);
      p.style.left=`${10+Math.random()*80}%`; p.style.top=`${35+Math.random()*55}%`;
      p.style.setProperty("--dx",`${(Math.random()-.5)*210}px`); p.style.setProperty("--dy",`${-60-Math.random()*190}px`);
      p.style.animationDelay=`${Math.random()*.22}s`; holder.append(p);
    }
  }
  function nextCard() {
    if(!currentPack)return;
    if(currentIndex>=currentPack.cards.length-1){showCollection();return;}
    taskCard.classList.add("is-leaving"); playTone(currentPack.cards[currentIndex].level);
    setTimeout(()=>renderCard(currentIndex+1),320);
  }
  document.getElementById("nextCard").addEventListener("click",nextCard);
  cardStage.addEventListener("pointerdown",event=>{pointerStart={x:event.clientX,y:event.clientY};});
  cardStage.addEventListener("pointerup",event=>{
    if(!pointerStart)return;
    const dx=event.clientX-pointerStart.x,dy=event.clientY-pointerStart.y;
    if(dx < -45 && Math.abs(dx)>Math.abs(dy)) nextCard();
    else if(Math.abs(dx)<12 && Math.abs(dy)<12 && event.target===cardStage) nextCard();
    pointerStart=null;
  });
  cardStage.addEventListener("keydown",event=>{if(event.key==="ArrowLeft"||event.key==="Enter"||event.key===" "){event.preventDefault();nextCard();}});

  function showCollection() {
    const grid=document.getElementById("collectionGrid"); grid.replaceChildren();
    document.getElementById("collectionSummary").textContent=`${currentPack.cards.length} kad dikumpulkan · ${new Set(currentPack.cards.map(card=>card.level)).size} tahap kad`;
    currentPack.cards.forEach((card,index)=>{
      const preview=el("article","collection-card");
      preview.style.setProperty("--tier",COLORS[card.level]||COLORS.Common);
      preview.style.setProperty("--delay",`${Math.min(index*35,900)}ms`);
      preview.dataset.level=card.level;
      const meta=el("div","card-meta"); meta.append(el("span","card-tier",card.level)); meta.append(el("span","role-chip",card.role||"TUGASAN")); meta.append(el("span","card-stars","★".repeat(STAR_COUNT[card.level]||1)));
      preview.append(meta,el("h3","card-title",card.title));
      const art=el("div","card-art"); const pos=ART_POSITIONS[Math.max(0,Math.min(5,Number(card.art)||0))].split(" "); art.style.setProperty("--art-x",pos[0]);art.style.setProperty("--art-y",pos[1]); preview.append(art);
      preview.append(el("div","card-field",card.field||"PENGURUSAN SEKOLAH"));
      preview.append(el("p","card-description",card.description||"Melaksanakan tugasan mengikut Buku Pengurusan 2025."));
      preview.append(el("div","card-divider"));
      const foot=el("div","card-foot"); const school=el("span","card-school");school.append(el("span","school-crest"),el("b","","SMK Convent Klang"));foot.append(school,el("span","card-edition","Edisi 2025"));preview.append(foot);
      grid.append(preview);
    });
    showScreen("collectionScreen");
    setTimeout(()=>document.getElementById("collectionScreen").scrollTo({top:0}),20);
    playTone("Legendary");
  }
  document.getElementById("backToPack").addEventListener("click",()=>{
    packStage.classList.remove("is-torn");document.getElementById("tearButton").disabled=false;showScreen("packScreen");
  });
  document.getElementById("signOut").addEventListener("click",()=>{
    currentPack=null;pinInputs.forEach(input=>input.value="");pinError.textContent="";packStage.classList.remove("is-torn");document.getElementById("tearButton").disabled=false;showScreen("loginScreen");pinInputs[0].focus();
  });

  function playTone(level) {
    if(!soundOn)return;
    try{
      audioContext ||= new (window.AudioContext||window.webkitAudioContext)();
      if(audioContext.state==="suspended")audioContext.resume();
      const count={Common:1,Uncommon:2,Rare:3,Epic:4,Legendary:6,Mythic:8}[level]||2;
      const base={Common:440,Uncommon:520,Rare:620,Epic:720,Legendary:850,Mythic:980}[level]||520;
      for(let i=0;i<count;i++){
        const osc=audioContext.createOscillator(),gain=audioContext.createGain();
        osc.type=i%2?"triangle":"sine";osc.frequency.setValueAtTime(base*(1+i*.14),audioContext.currentTime+i*.035);
        gain.gain.setValueAtTime(.0001,audioContext.currentTime+i*.035);gain.gain.exponentialRampToValueAtTime(.045/(i+1),audioContext.currentTime+i*.035+.018);gain.gain.exponentialRampToValueAtTime(.0001,audioContext.currentTime+i*.035+.28);
        osc.connect(gain);gain.connect(audioContext.destination);osc.start(audioContext.currentTime+i*.035);osc.stop(audioContext.currentTime+i*.035+.3);
      }
    }catch(_){/* Audio remains optional when the browser blocks it. */}
  }
  soundToggle.addEventListener("click",()=>{
    soundOn=!soundOn;soundToggle.textContent=soundOn?"♫":"♪";soundToggle.setAttribute("aria-label",soundOn?"Matikan bunyi":"Hidupkan bunyi");
    if(soundOn)playTone("Rare");
  });
  document.getElementById("helpButton").addEventListener("click",()=>helpDialog.showModal());
  document.getElementById("closeHelp").addEventListener("click",()=>helpDialog.close());
  helpDialog.addEventListener("click",event=>{if(event.target===helpDialog)helpDialog.close();});

  if(!window.crypto?.subtle){pinError.textContent="Pelayar ini tidak menyokong buka pek selamat.";}
})();

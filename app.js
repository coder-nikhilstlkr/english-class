/* English Class — teacher/student app (static, runs on GitHub Pages, data in Supabase) */
(() => {
  const cfg = window.APP_CONFIG || {};
  const $app = document.getElementById("app");
  const $user = document.getElementById("userbox");

  if (!cfg.SUPABASE_URL || cfg.SUPABASE_URL.includes("YOUR-PROJECT")) {
    $app.innerHTML = `<div class="card auth-box"><h1>Setup needed</h1>
      <p class="muted">Open <b>config.js</b> and paste your Supabase project URL and anon key. See README.md.</p></div>`;
    return;
  }

  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  const state = { session: null, profile: null };
  let live = null; // active realtime session

  /* ───────────── helpers ───────────── */
  const h = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const on = (sel, ev, fn, root = document) => $$(sel, root).forEach((el) => el.addEventListener(ev, fn));
  const isTeacher = () => state.profile?.role === "teacher";
  const uid = () => Math.random().toString(36).slice(2, 10);

  let toastTimer;
  function toast(msg, isError = false) {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast" + (isError ? " error" : "");
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), isError ? 5000 : 2500);
  }

  async function q(promise) {
    const { data, error } = await promise;
    if (error) {
      toast(error.message || "Something went wrong. Please try again.", true);
      throw error;
    }
    return data;
  }

  function speak(text, lang = "en-IN") {
    if (!("speechSynthesis" in window) || !text) return toast("Read-aloud isn't supported in this browser.", true);
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = 0.85;
    const voices = speechSynthesis.getVoices();
    const v = voices.find((x) => x.lang === lang) || voices.find((x) => x.lang.startsWith(lang.split("-")[0]));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  }
  if ("speechSynthesis" in window) speechSynthesis.getVoices();

  const norm = (s) =>
    String(s ?? "").toLowerCase().replace(/[’‘`]/g, "'").replace(/[^\p{L}\p{N}' ]/gu, " ").replace(/\s+/g, " ").trim();

  function isCorrect(question, given) {
    if (question.type === "mcq") return given !== "" && given != null && Number(given) === Number(question.answer);
    const keys = String(question.answer ?? "").split("|").map(norm).filter(Boolean);
    return keys.length > 0 && keys.includes(norm(given));
  }

  function makeCode() {
    const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  }

  const fmtDate = (d) => new Date(d).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const pct = (s, t) => (t ? Math.round((s / t) * 100) : 0);

  /* ───────────── starter content ───────────── */
  const STARTER_LESSON = {
    title: "Lesson 1: Introducing yourself",
    intro: "Goal: say 4 sentences about yourself without help. Remember: in English the verb comes early — \"I live in Pune\", not \"I Pune in live\". And always \"I like\", never \"Me like\".",
    items: [
      { marathi: "नमस्कार! तुम्ही कसे आहात?", english: "Hello! How are you?", note: "" },
      { marathi: "मी ठीक आहे, धन्यवाद. आणि तुम्ही?", english: "I am fine, thank you. And you?", note: "" },
      { marathi: "माझं नाव ___ आहे.", english: "My name is ___.", note: "" },
      { marathi: "मी ___ ची आहे.", english: "I am from ___.", note: "" },
      { marathi: "मी ___ मध्ये राहते.", english: "I live in ___.", note: "Verb comes early: I live in Pune (not: I Pune in live)." },
      { marathi: "मला ___ आवडतं.", english: "I like ___.", note: "Marathi says मला (to me), but English always says \"I like\" — never \"Me like\"." },
    ],
  };
  const STARTER_TEST = {
    title: "Test 1: Introducing yourself",
    questions: [
      { id: uid(), type: "mcq", prompt: "Choose the correct sentence.", options: ["Me like tea.", "I like tea.", "I tea like."], answer: 1 },
      { id: uid(), type: "mcq", prompt: "Someone says \"How are you?\" What do you answer?", options: ["My name is fine.", "I am fine, thank you.", "I am from fine."], answer: 1 },
      { id: uid(), type: "fill", prompt: "My ___ is Priya.", answer: "name" },
      { id: uid(), type: "fill", prompt: "I live ___ Mumbai.", answer: "in" },
      { id: uid(), type: "translate", prompt: "Translate into English", marathi: "मला चहा आवडतो.", answer: "I like tea" },
      { id: uid(), type: "translate", prompt: "Translate into English", marathi: "मी पुण्यात राहते.", answer: "I live in Pune" },
    ],
  };

  /* ───────────── auth ───────────── */
  async function loadProfile() {
    state.profile = null;
    if (!state.session) return;
    const { data } = await sb.from("profiles").select("*").eq("id", state.session.user.id).maybeSingle();
    state.profile = data;
  }

  function renderUserbox() {
    if (!state.profile) {
      $user.innerHTML = state.session ? `<button class="ghost" id="signout">Sign out</button>` : "";
      on("#signout", "click", async () => { await sb.auth.signOut(); location.hash = "#/"; });
      return;
    }
    $user.innerHTML = `<span>${h(state.profile.name)} · <span class="pill ${isTeacher() ? "" : "good"}">${isTeacher() ? "Teacher" : "Student"}</span></span>
      <button class="ghost" id="signout">Sign out</button>`;
    on("#signout", "click", async () => { await sb.auth.signOut(); location.hash = "#/"; });
  }

  function renderAuth(mode = "signin") {
    let role = "student";
    $app.innerHTML = `<div class="card auth-box">
      <h1>${mode === "signin" ? "Sign in" : "Create account"}</h1>
      <p class="muted small">${mode === "signin" ? "Welcome back." : "Teacher and student each make their own account."}</p>
      <form id="authform">
        ${mode === "signup" ? `
          <div class="field"><label for="name">Your name</label><input id="name" required autocomplete="name" /></div>
          <div class="field"><label>I am the</label>
            <div class="seg"><button type="button" data-role="teacher">Teacher</button><button type="button" data-role="student" class="active">Student</button></div>
          </div>` : ""}
        <div class="field"><label for="email">Email</label><input id="email" type="email" required autocomplete="email" /></div>
        <div class="field"><label for="pw">Password</label><input id="pw" type="password" required minlength="6" autocomplete="${mode === "signin" ? "current-password" : "new-password"}" /></div>
        <button class="primary" style="width:100%" type="submit">${mode === "signin" ? "Sign in" : "Create account"}</button>
      </form>
      <p class="small center" style="margin-top:14px">${mode === "signin" ? `New here? <a href="#" id="swap">Create an account</a>` : `Already have an account? <a href="#" id="swap">Sign in</a>`}</p>
    </div>`;
    on("#swap", "click", (e) => { e.preventDefault(); renderAuth(mode === "signin" ? "signup" : "signin"); });
    on("[data-role]", "click", (e) => {
      role = e.currentTarget.dataset.role;
      $$("[data-role]").forEach((b) => b.classList.toggle("active", b.dataset.role === role));
    });
    on("#authform", "submit", async (e) => {
      e.preventDefault();
      const btn = $("#authform button[type=submit]");
      btn.disabled = true;
      const email = $("#email").value.trim();
      const password = $("#pw").value;
      try {
        if (mode === "signin") {
          await q(sb.auth.signInWithPassword({ email, password }));
        } else {
          const data = await q(sb.auth.signUp({ email, password, options: { data: { name: $("#name").value.trim(), role } } }));
          if (!data.session) {
            toast("Account created. Check your email to confirm, then sign in.");
            renderAuth("signin");
          }
        }
      } catch (_) { /* toast shown */ } finally { btn.disabled = false; }
    });
  }

  /* ───────────── home ───────────── */
  async function renderHome() {
    if (isTeacher()) {
      const classes = await q(sb.from("classes").select("*").eq("teacher_id", state.profile.id).order("created_at"));
      $app.innerHTML = `<h1>Your classes</h1><p class="muted">Share a class code with your student so she can join.</p>
        <div class="grid" style="margin-top:16px">
          ${classes.map((c) => `<a class="card" href="#/class/${c.id}" style="color:inherit;text-decoration:none">
            <h3>${h(c.name)}</h3><div class="muted small">Code: <b>${h(c.code)}</b></div></a>`).join("")}
        </div>
        ${classes.length ? "" : `<div class="card empty"><p>No classes yet. Create your first one below.</p></div>`}
        <div class="card"><h3>Create a class</h3>
          <form id="newclass" class="row"><input id="cname" placeholder="e.g. Spoken English — Evening" required style="flex:1;min-width:200px" />
          <button class="primary">Create class</button></form></div>`;
      on("#newclass", "submit", async (e) => {
        e.preventDefault();
        const c = await q(sb.from("classes").insert({ name: $("#cname").value.trim(), code: makeCode(), teacher_id: state.profile.id }).select().single());
        location.hash = `#/class/${c.id}`;
      });
    } else {
      const rows = await q(sb.from("class_members").select("class_id, classes(*)").eq("student_id", state.profile.id));
      $app.innerHTML = `<h1>My classes</h1>
        <div class="grid" style="margin-top:16px">
          ${rows.map((r) => `<a class="card" href="#/class/${r.class_id}" style="color:inherit;text-decoration:none"><h3>${h(r.classes?.name)}</h3><div class="muted small">Open lessons and tests</div></a>`).join("")}
        </div>
        ${rows.length ? "" : `<div class="card empty"><p>You haven't joined a class yet. Ask your teacher for the class code.</p></div>`}
        <div class="card"><h3>Join a class</h3>
          <form id="join" class="row"><input id="code" placeholder="Class code, e.g. K7PQ2M" required style="flex:1;min-width:160px;text-transform:uppercase" />
          <button class="primary">Join class</button></form></div>`;
      on("#join", "submit", async (e) => {
        e.preventDefault();
        const c = await q(sb.rpc("join_class", { p_code: $("#code").value }));
        toast(`Joined ${c.name}`);
        location.hash = `#/class/${c.id}`;
      });
    }
  }

  /* ───────────── class ───────────── */
  async function renderClass(id, tab = "lessons") {
    const cls = await q(sb.from("classes").select("*").eq("id", id).single());
    const [lessons, tests] = await Promise.all([
      q(sb.from("lessons").select("id,title,items,position,created_at,practice").eq("class_id", id).order("position").order("created_at")),
      q(sb.from("tests").select("id,title,published,questions,created_at").eq("class_id", id).order("created_at")),
    ]);
    const testIds = tests.map((t) => t.id);
    const attempts = testIds.length
      ? await q(sb.from("attempts").select("id,test_id,student_id,score,total,created_at").in("test_id", testIds).order("created_at", { ascending: false }))
      : [];

    const tabs = isTeacher() ? [["lessons", "Lessons"], ["tests", "Tests"], ["students", "Students & scores"]] : [["lessons", "Lessons"], ["tests", "Tests"]];

    $app.innerHTML = `<a class="crumb" href="#/">← All classes</a>
      <div class="spread"><div><h1>${h(cls.name)}</h1>
        ${isTeacher() ? `<div class="row small muted">Class code <span class="code">${h(cls.code)}</span><button class="ghost" id="copycode">Copy</button></div>` : ""}</div>
        <a class="btn primary" href="#/live/${id}">🔴 ${isTeacher() ? "Start live session" : "Join live session"}</a></div>
      <div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? "active" : ""}">${l}</button>`).join("")}</div>
      <div id="tabbody"></div>`;
    on("#copycode", "click", () => navigator.clipboard?.writeText(cls.code).then(() => toast("Code copied")));
    on("[data-tab]", "click", (e) => { history.replaceState(null, "", `#/class/${id}/${e.currentTarget.dataset.tab}`); renderClass(id, e.currentTarget.dataset.tab); });
    const body = $("#tabbody");

    if (tab === "lessons") {
      body.innerHTML = `${isTeacher() ? `<div class="row" style="margin-bottom:12px"><button class="primary" id="newlesson">New lesson</button>
          ${lessons.length ? "" : `<button id="starter">Add starter Lesson 1 + Test 1</button>`}</div>` : ""}
        ${lessons.length ? lessons.map((l, i) => `<a class="card spread" href="#/lesson/${l.id}" style="color:inherit;text-decoration:none">
            <div><h3>${h(l.title)}</h3><div class="muted small">${(l.items || []).length} phrases ${l.practice ? `<span class="pill good">🧮 Practice sheet</span>` : ""}</div></div><span class="muted">Lesson ${i + 1} →</span></a>`).join("")
          : `<div class="card empty"><p>${isTeacher() ? "No lessons yet. Write one, or add the ready-made Lesson 1." : "Your teacher hasn't added lessons yet."}</p></div>`}`;
      on("#newlesson", "click", async () => {
        const l = await q(sb.from("lessons").insert({ class_id: id, title: `Lesson ${lessons.length + 1}`, items: [{ marathi: "", english: "", note: "" }], position: lessons.length }).select().single());
        location.hash = `#/lesson/${l.id}/edit`;
      });
      on("#starter", "click", async () => {
        await q(sb.from("lessons").insert({ class_id: id, ...STARTER_LESSON, position: 0 }));
        await q(sb.from("tests").insert({ class_id: id, ...STARTER_TEST, published: false }));
        toast("Lesson 1 and Test 1 added");
        renderClass(id, "lessons");
      });
    }

    if (tab === "tests") {
      const mine = (tid) => attempts.filter((a) => a.test_id === tid && a.student_id === state.profile.id);
      body.innerHTML = `${isTeacher() ? `<div class="row" style="margin-bottom:12px"><button class="primary" id="newtest">New test</button></div>` : ""}
        ${tests.length ? tests.map((t) => {
          const n = (t.questions || []).length;
          if (isTeacher()) {
            const count = attempts.filter((a) => a.test_id === t.id).length;
            return `<div class="card spread"><div><h3>${h(t.title)}</h3>
                <div class="row small muted">${n} questions · ${count} attempt${count === 1 ? "" : "s"} ${t.published ? `<span class="pill good">Published</span>` : `<span class="pill gray">Draft — hidden from student</span>`}</div></div>
              <div class="row"><a class="btn" href="#/test/${t.id}/edit">Edit</a><a class="btn" href="#/results/${t.id}">Results</a></div></div>`;
          }
          const m = mine(t.id);
          const best = m.reduce((b, a) => Math.max(b, pct(a.score, a.total)), -1);
          return `<div class="card spread"><div><h3>${h(t.title)}</h3><div class="small muted">${n} questions ${best >= 0 ? `· Best score <b>${best}%</b>` : ""}</div></div>
            <a class="btn primary" href="#/test/${t.id}/take">${m.length ? "Try again" : "Start test"}</a></div>`;
        }).join("") : `<div class="card empty"><p>${isTeacher() ? "No tests yet." : "No tests available yet."}</p></div>`}`;
      on("#newtest", "click", async () => {
        const t = await q(sb.from("tests").insert({ class_id: id, title: `Test ${tests.length + 1}`, questions: [] }).select().single());
        location.hash = `#/test/${t.id}/edit`;
      });
    }

    if (tab === "students") {
      const members = await q(sb.from("class_members").select("student_id, joined_at, profiles(name)").eq("class_id", id));
      const practiceLessons = lessons.filter((l) => l.practice);
      const pprog = practiceLessons.length
        ? await q(sb.from("practice_progress").select("lesson_id,student_id,done,total,updated_at").in("lesson_id", practiceLessons.map((l) => l.id)))
        : [];
      body.innerHTML = members.length ? members.map((m) => {
        const theirs = attempts.filter((a) => a.student_id === m.student_id);
        const avg = theirs.length ? Math.round(theirs.reduce((s, a) => s + pct(a.score, a.total), 0) / theirs.length) : null;
        return `<div class="card"><div class="spread"><div><h3>${h(m.profiles?.name || "Student")}</h3>
            <div class="small muted">Joined ${fmtDate(m.joined_at)} · ${theirs.length} test attempt${theirs.length === 1 ? "" : "s"}${avg != null ? ` · Average <b>${avg}%</b>` : ""}</div></div>
            <button class="danger" data-remove="${m.student_id}">Remove from class</button></div>
          ${theirs.length ? `<div style="margin-top:10px">${theirs.slice(0, 8).map((a) => {
            const t = tests.find((x) => x.id === a.test_id);
            const p = pct(a.score, a.total);
            return `<div class="answer-row small"><span>${h(t?.title)}</span><span class="muted">${fmtDate(a.created_at)}</span><span class="pill ${p >= 70 ? "good" : "bad"}">${a.score}/${a.total} · ${p}%</span></div>`;
          }).join("")}</div>` : ""}
          ${pprog.some((x) => x.student_id === m.student_id) ? `<div style="margin-top:6px">${pprog.filter((x) => x.student_id === m.student_id).map((x) => {
            const l = practiceLessons.find((y) => y.id === x.lesson_id);
            return `<div class="answer-row small"><a href="#/practice/${x.lesson_id}">🧮 ${h(l?.title)}</a><span class="muted">${fmtDate(x.updated_at)}</span><span class="pill ${x.done === x.total ? "good" : "gray"}">${x.done}/${x.total} tasks</span></div>`;
          }).join("")}</div>` : ""}</div>`;
      }).join("") : `<div class="card empty"><p>No students yet. Share the class code <b>${h(cls.code)}</b>. She signs up as a Student, then taps "Join a class".</p></div>`;
      on("[data-remove]", "click", async (e) => {
        if (!confirm("Remove this student from the class? Their test results stay saved.")) return;
        await q(sb.from("class_members").delete().eq("class_id", id).eq("student_id", e.currentTarget.dataset.remove));
        renderClass(id, "students");
      });
    }
  }

  /* ───────────── lesson ───────────── */
  async function renderLesson(id, edit = false) {
    const l = await q(sb.from("lessons").select("*").eq("id", id).single());
    if (edit && isTeacher()) return renderLessonEditor(l);
    const items = l.items || [];
    $app.innerHTML = `<a class="crumb" href="#/class/${l.class_id}">← Back to class</a>
      <div class="spread"><h1>${h(l.title)}</h1>${isTeacher() ? `<a class="btn" href="#/lesson/${id}/edit">Edit lesson</a>` : ""}</div>
      ${l.intro ? `<p class="muted">${h(l.intro)}</p>` : ""}
      ${l.practice ? `<div class="card spread" style="border-color:#217346">
          <div><h3>🧮 Practice in the Excel sheet</h3><div class="small muted">${(l.practice.tasks || []).length} tasks · ticks ✅ by itself when you get it right</div></div>
          <a class="btn primary" href="#/practice/${id}" style="background:#217346;border-color:#217346">${isTeacher() ? "Open / watch student" : "Start practice"}</a></div>` : ""}
      <div class="card">
        <div class="spread small muted" style="margin-bottom:6px"><span>Marathi</span><span>English</span><span></span></div>
        ${items.length ? items.map((it, i) => `<div class="phrase">
            <div class="mr">${h(it.marathi)}</div>
            <div class="en">${h(it.english)}</div>
            <button class="icon" data-say="${i}" aria-label="Listen" title="Listen">🔊</button>
            ${it.note ? `<div class="note">💡 ${h(it.note)}</div>` : ""}
          </div>`).join("") : `<div class="empty"><p>This lesson has no phrases yet.</p></div>`}
      </div>
      ${items.length ? `<div class="card"><h3>Practice: hide the English</h3><p class="small muted">Read the Marathi, say it in English out loud, then reveal.</p>
        <div id="practice"></div></div>` : ""}`;
    on("[data-say]", "click", (e) => speak(items[e.currentTarget.dataset.say].english.replace(/_+/g, "something")));

    // flashcard practice
    let idx = 0, shown = false;
    const pr = $("#practice");
    function drawCard() {
      if (!pr) return;
      const it = items[idx];
      pr.innerHTML = `<div class="live-stage" style="padding:16px">
          <div class="small muted">${idx + 1} / ${items.length}</div>
          <div class="mr big">${h(it.marathi)}</div>
          ${shown ? `<div class="big">${h(it.english)}</div>` : `<div class="muted">Say it in English…</div>`}
        </div>
        <div class="row" style="justify-content:center">
          <button id="prev" ${idx === 0 ? "disabled" : ""}>← Previous</button>
          ${shown ? `<button id="listen">🔊 Listen</button>` : `<button class="primary" id="reveal">Show answer</button>`}
          <button id="next" ${idx === items.length - 1 ? "disabled" : ""}>Next →</button>
        </div>`;
      on("#reveal", "click", () => { shown = true; drawCard(); speak(it.english.replace(/_+/g, "something")); }, pr);
      on("#listen", "click", () => speak(it.english.replace(/_+/g, "something")), pr);
      on("#prev", "click", () => { idx--; shown = false; drawCard(); }, pr);
      on("#next", "click", () => { idx++; shown = false; drawCard(); }, pr);
    }
    if (items.length) drawCard();
  }

  function renderLessonEditor(l) {
    let items = (l.items || []).map((x) => ({ ...x }));
    function collect() {
      items = $$(".item-edit").map((row) => ({
        marathi: $(".i-mr", row).value, english: $(".i-en", row).value, note: $(".i-note", row).value,
      }));
    }
    function draw() {
      $app.innerHTML = `<a class="crumb" href="#/lesson/${l.id}">← Back to lesson</a>
        <h1>Edit lesson</h1>
        <div class="card">
          <div class="field"><label for="ltitle">Title</label><input id="ltitle" value="${h(l.title)}" /></div>
          <div class="field"><label for="lintro">Intro / goal (optional)</label><textarea id="lintro">${h(l.intro)}</textarea></div>
        </div>
        <h2>Phrases</h2>
        <div id="items">${items.map((it, i) => `<div class="card item-edit">
            <div class="spread" style="margin-bottom:8px"><b class="small">Phrase ${i + 1}</b>
              <div class="row"><button class="icon ghost" data-up="${i}" ${i === 0 ? "disabled" : ""} aria-label="Move up">↑</button>
              <button class="icon ghost" data-down="${i}" ${i === items.length - 1 ? "disabled" : ""} aria-label="Move down">↓</button>
              <button class="danger ghost" data-del="${i}">Delete</button></div></div>
            <div class="grid" style="grid-template-columns:1fr 1fr">
              <div><label>Marathi</label><input class="i-mr mr" value="${h(it.marathi)}" /></div>
              <div><label>English</label><input class="i-en" value="${h(it.english)}" /></div>
            </div>
            <div style="margin-top:8px"><label>Tip (optional)</label><input class="i-note" value="${h(it.note)}" placeholder="e.g. common mistake to avoid" /></div>
          </div>`).join("")}</div>
        <div class="row"><button id="additem">+ Add phrase</button></div>
        <details class="card" style="margin-top:16px" ${l.practice ? "open" : ""}><summary><b>🧮 Excel practice sheet (advanced)</b></summary>
          <p class="small muted">Tasks and the starting sheet as JSON. Leave empty for no practice sheet. Tip: open the practice page and use "Save as starting sheet" to set the sheet visually.</p>
          <textarea id="lpractice" style="min-height:200px;font-family:ui-monospace,monospace;font-size:12px">${h(l.practice ? JSON.stringify(l.practice, null, 1) : "")}</textarea></details>
        <div class="row" style="margin-top:20px"><button class="primary" id="save">Save lesson</button>
          <button class="danger" id="dellesson">Delete lesson</button></div>`;
      $("#lpractice").addEventListener("input", (e) => { l._pj = e.target.value; });
      if (l._pj != null) $("#lpractice").value = l._pj;
      on("#additem", "click", () => { collect(); items.push({ marathi: "", english: "", note: "" }); draw(); });
      on("[data-del]", "click", (e) => { collect(); items.splice(+e.currentTarget.dataset.del, 1); draw(); });
      on("[data-up]", "click", (e) => { collect(); const i = +e.currentTarget.dataset.up; [items[i - 1], items[i]] = [items[i], items[i - 1]]; draw(); });
      on("[data-down]", "click", (e) => { collect(); const i = +e.currentTarget.dataset.down; [items[i + 1], items[i]] = [items[i], items[i + 1]]; draw(); });
      on("#save", "click", async () => {
        collect();
        l.title = $("#ltitle").value.trim() || "Untitled lesson";
        l.intro = $("#lintro").value.trim();
        const clean = items.filter((x) => x.marathi.trim() || x.english.trim());
        let practice = null;
        const pj = $("#lpractice").value.trim();
        if (pj) { try { practice = JSON.parse(pj); } catch (_) { return toast("The practice JSON has a mistake. Fix it or clear the box.", true); } }
        l.practice = practice;
        await q(sb.from("lessons").update({ title: l.title, intro: l.intro, items: clean, practice }).eq("id", l.id));
        toast("Lesson saved");
        location.hash = `#/lesson/${l.id}`;
      });
      on("#dellesson", "click", async () => {
        if (!confirm(`Delete "${l.title}"? This can't be undone.`)) return;
        await q(sb.from("lessons").delete().eq("id", l.id));
        toast("Lesson deleted");
        location.hash = `#/class/${l.class_id}`;
      });
      ["#ltitle", "#lintro"].forEach((s) => $(s).addEventListener("input", () => { l.title = $("#ltitle").value; l.intro = $("#lintro").value; }));
    }
    draw();
  }

  /* ───────────── test editor ───────────── */
  async function renderTestEdit(id) {
    const t = await q(sb.from("tests").select("*").eq("id", id).single());
    let qs = (t.questions || []).map((x) => ({ ...x, options: x.options ? [...x.options] : undefined }));
    const TYPE_LABEL = { mcq: "Multiple choice", fill: "Fill in the blank", translate: "Translate Marathi → English" };

    function collect() {
      t.title = $("#ttitle").value;
      t.published = $("#tpub").checked;
      qs = $$(".q-edit").map((row, i) => {
        const base = { id: qs[i].id || uid(), type: qs[i].type, prompt: $(".q-prompt", row).value };
        if (base.type === "mcq") {
          base.options = $$(".q-opt", row).map((o) => o.value);
          const checked = $(".q-ans:checked", row);
          base.answer = checked ? +checked.value : 0;
        } else {
          base.answer = $(".q-answer", row).value;
          if (base.type === "translate") base.marathi = $(".q-mr", row).value;
        }
        return base;
      });
    }

    function draw() {
      $app.innerHTML = `<a class="crumb" href="#/class/${t.class_id}/tests">← Back to class</a>
        <h1>Edit test</h1>
        <div class="card">
          <div class="field"><label for="ttitle">Test title</label><input id="ttitle" value="${h(t.title)}" /></div>
          <label class="opt" style="max-width:360px"><input type="checkbox" id="tpub" ${t.published ? "checked" : ""} /> Published (student can see and take it)</label>
        </div>
        <h2>Questions (${qs.length})</h2>
        ${qs.map((x, i) => `<div class="card q-edit">
          <div class="spread" style="margin-bottom:8px"><span><b>Q${i + 1}</b> <span class="pill gray">${TYPE_LABEL[x.type]}</span></span>
            <button class="danger ghost" data-del="${i}">Delete</button></div>
          ${x.type === "translate" ? `<div class="field"><label>Marathi sentence</label><input class="q-mr mr" value="${h(x.marathi)}" /></div>` : ""}
          <div class="field"><label>${x.type === "fill" ? "Sentence (use ___ for the blank)" : "Question / instruction"}</label>
            <input class="q-prompt" value="${h(x.prompt)}" /></div>
          ${x.type === "mcq" ? `<label>Options (select the correct one)</label>
              ${(x.options || []).map((o, oi) => `<div class="row" style="margin:6px 0;flex-wrap:nowrap">
                <input type="radio" name="ans-${i}" class="q-ans" value="${oi}" ${Number(x.answer) === oi ? "checked" : ""} style="width:auto" aria-label="Correct answer" />
                <input class="q-opt" value="${h(o)}" />
                <button class="icon ghost" data-delopt="${i}:${oi}" aria-label="Remove option">✕</button></div>`).join("")}
              <button class="ghost" data-addopt="${i}">+ Add option</button>`
            : `<div class="field"><label>Correct answer <span class="muted small">(separate alternatives with | e.g. I'm fine|I am fine)</span></label>
                <input class="q-answer" value="${h(x.answer)}" /></div>`}
        </div>`).join("")}
        ${qs.length ? "" : `<div class="card empty"><p>No questions yet. Add one below.</p></div>`}
        <div class="row"><button data-add="mcq">+ Multiple choice</button><button data-add="fill">+ Fill in the blank</button><button data-add="translate">+ Translate</button></div>
        <div class="row" style="margin-top:20px"><button class="primary" id="save">Save test</button>
          <button class="danger" id="deltest">Delete test</button></div>`;

      on("[data-add]", "click", (e) => {
        collect();
        const type = e.currentTarget.dataset.add;
        qs.push(type === "mcq" ? { id: uid(), type, prompt: "", options: ["", "", ""], answer: 0 }
          : type === "fill" ? { id: uid(), type, prompt: "", answer: "" }
          : { id: uid(), type, prompt: "Translate into English", marathi: "", answer: "" });
        draw();
      });
      on("[data-del]", "click", (e) => { collect(); qs.splice(+e.currentTarget.dataset.del, 1); draw(); });
      on("[data-addopt]", "click", (e) => { collect(); qs[+e.currentTarget.dataset.addopt].options.push(""); draw(); });
      on("[data-delopt]", "click", (e) => {
        collect();
        const [qi, oi] = e.currentTarget.dataset.delopt.split(":").map(Number);
        const x = qs[qi];
        if (x.options.length <= 2) return toast("A question needs at least 2 options.", true);
        x.options.splice(oi, 1);
        if (x.answer >= x.options.length) x.answer = 0;
        draw();
      });
      on("#save", "click", async () => {
        collect();
        const bad = qs.findIndex((x) => !String(x.prompt).trim() || (x.type === "mcq" ? x.options.some((o) => !o.trim()) : !String(x.answer).trim()));
        if (bad >= 0) return toast(`Q${bad + 1} is incomplete — fill in the question, options and answer.`, true);
        await q(sb.from("tests").update({ title: t.title.trim() || "Untitled test", published: t.published, questions: qs }).eq("id", id));
        toast("Test saved");
        location.hash = `#/class/${t.class_id}/tests`;
      });
      on("#deltest", "click", async () => {
        if (!confirm(`Delete "${t.title}" and all its results? This can't be undone.`)) return;
        await q(sb.from("tests").delete().eq("id", id));
        location.hash = `#/class/${t.class_id}/tests`;
      });
    }
    draw();
  }

  /* ───────────── take test ───────────── */
  function questionHTML(x, i, given, reveal) {
    const head = `<div class="small muted">Question ${i + 1}</div>`;
    if (x.type === "mcq") {
      return `<div class="q">${head}<h3>${h(x.prompt)}</h3>
        ${x.options.map((o, oi) => {
          let cls = "";
          if (reveal) cls = oi === Number(x.answer) ? "right" : Number(given) === oi ? "wrong" : "";
          return `<label class="opt ${cls}"><input type="radio" name="a-${i}" value="${oi}" ${Number(given) === oi && given !== "" ? "checked" : ""} ${reveal ? "disabled" : ""}/> ${h(o)}</label>`;
        }).join("")}</div>`;
    }
    const ok = reveal && isCorrect(x, given);
    return `<div class="q">${head}
      ${x.type === "translate" ? `<h3>${h(x.prompt)}</h3><div class="mr" style="font-size:20px;margin:6px 0">${h(x.marathi)}</div>` : `<h3>${h(x.prompt)}</h3>`}
      <input name="a-${i}" value="${h(given)}" placeholder="Type your answer" autocomplete="off" ${reveal ? "disabled" : ""} />
      ${reveal ? `<div style="margin-top:6px" class="${ok ? "result-good" : "result-bad"}">${ok ? "✓ Correct" : `✗ Correct answer: ${h(String(x.answer).split("|")[0])}`}</div>` : ""}
    </div>`;
  }

  async function renderTestTake(id) {
    const t = await q(sb.from("tests").select("*").eq("id", id).single());
    const qs = t.questions || [];
    $app.innerHTML = `<a class="crumb" href="#/class/${t.class_id}/tests">← Back to class</a>
      <h1>${h(t.title)}</h1><p class="muted">${qs.length} questions. Take your time.</p>
      <form id="testform" class="card">${qs.map((x, i) => questionHTML(x, i, "", false)).join("")}</form>
      <div class="row"><button class="primary" id="submit">Submit answers</button></div>`;
    on("#submit", "click", async () => {
      const form = $("#testform");
      const answers = qs.map((x, i) => {
        const given = x.type === "mcq" ? ($(`input[name=a-${i}]:checked`, form)?.value ?? "") : $(`input[name=a-${i}]`, form).value;
        return { given, correct: isCorrect(x, given) };
      });
      const blank = answers.filter((a) => a.given === "").length;
      if (blank && !confirm(`${blank} question${blank > 1 ? "s are" : " is"} unanswered. Submit anyway?`)) return;
      const score = answers.filter((a) => a.correct).length;
      $("#submit").disabled = true;
      try {
        await q(sb.from("attempts").insert({ test_id: id, student_id: state.profile.id, answers, score, total: qs.length }));
      } catch (_) { $("#submit").disabled = false; return; }
      const p = pct(score, qs.length);
      $app.innerHTML = `<a class="crumb" href="#/class/${t.class_id}/tests">← Back to class</a>
        <div class="card center"><div class="muted">Your score</div><div class="score-big">${score} / ${qs.length}</div>
          <div class="pill ${p >= 70 ? "good" : "bad"}">${p}% ${p >= 90 ? "· Excellent! 🎉" : p >= 70 ? "· Well done!" : "· Keep practising 💪"}</div></div>
        <h2>Review</h2>
        <div class="card">${qs.map((x, i) => questionHTML(x, i, answers[i].given, true)).join("")}</div>
        <div class="row"><a class="btn primary" href="#/test/${id}/take">Try again</a><a class="btn" href="#/class/${t.class_id}/tests">Back to class</a></div>`;
      window.scrollTo(0, 0);
    });
  }

  /* ───────────── results (teacher) ───────────── */
  async function renderResults(id) {
    const t = await q(sb.from("tests").select("*").eq("id", id).single());
    const attempts = await q(sb.from("attempts").select("*, profiles(name)").eq("test_id", id).order("created_at", { ascending: false }));
    const qs = t.questions || [];
    $app.innerHTML = `<a class="crumb" href="#/class/${t.class_id}/tests">← Back to class</a>
      <h1>Results: ${h(t.title)}</h1>
      <p class="muted small">Auto-marking is strict on spelling. If an answer is right in a different way, tap it to mark it correct.</p>
      ${attempts.length ? attempts.map((a) => {
        const p = pct(a.score, a.total);
        return `<div class="card" data-att="${a.id}">
          <div class="spread"><div><h3>${h(a.profiles?.name || "Student")}</h3><div class="small muted">${fmtDate(a.created_at)}</div></div>
            <span class="pill ${p >= 70 ? "good" : "bad"}">${a.score}/${a.total} · ${p}%</span></div>
          <div style="margin-top:8px">${qs.map((x, i) => {
            const ans = (a.answers || [])[i] || { given: "", correct: false };
            const shown = x.type === "mcq" ? (x.options?.[ans.given] ?? "—") : ans.given || "—";
            const expected = x.type === "mcq" ? x.options?.[x.answer] : String(x.answer).split("|")[0];
            return `<div class="answer-row small"><div><b>Q${i + 1}.</b> ${h(x.type === "translate" ? x.marathi : x.prompt)}<br/>
                <span class="muted">Answer:</span> ${h(shown)} ${ans.correct ? "" : `<span class="muted">· Expected: ${h(expected)}</span>`}</div>
              <button class="${ans.correct ? "" : "danger"}" data-toggle="${a.id}:${i}" title="Tap to change">${ans.correct ? "✓ Correct" : "✗ Wrong"}</button></div>`;
          }).join("")}</div>
          <div class="field" style="margin-top:10px"><label>Note for student</label>
            <div class="row" style="flex-wrap:nowrap"><input class="note" value="${h(a.teacher_note)}" placeholder="e.g. Great job! Practise 'in' vs 'at'." /><button data-savenote="${a.id}">Save</button></div></div>
        </div>`;
      }).join("") : `<div class="card empty"><p>No attempts yet.${t.published ? "" : " This test is still a draft — publish it so the student can take it."}</p></div>`}`;

    on("[data-toggle]", "click", async (e) => {
      const [aid, qi] = e.currentTarget.dataset.toggle.split(":");
      const a = attempts.find((x) => x.id === aid);
      const answers = [...(a.answers || [])];
      while (answers.length < qs.length) answers.push({ given: "", correct: false });
      answers[+qi] = { ...answers[+qi], correct: !answers[+qi].correct };
      const score = answers.filter((x) => x.correct).length;
      await q(sb.from("attempts").update({ answers, score }).eq("id", aid));
      renderResults(id);
    });
    on("[data-savenote]", "click", async (e) => {
      const aid = e.currentTarget.dataset.savenote;
      const note = $(`[data-att="${aid}"] .note`).value;
      await q(sb.from("attempts").update({ teacher_note: note }).eq("id", aid));
      toast("Note saved");
    });
  }

  /* ───────────── live session ───────────── */
  function stopLive() {
    if (live?.channel) sb.removeChannel(live.channel);
    live = null;
  }

  async function renderLive(classId) {
    const cls = await q(sb.from("classes").select("*").eq("id", classId).single());
    const lessons = isTeacher() ? await q(sb.from("lessons").select("id,title,items").eq("class_id", classId).order("position").order("created_at")) : [];
    stopLive();
    live = { classId, prompt: null, answers: [], online: [], feedback: null, myAnswer: null };
    const me = state.profile;

    const channel = sb.channel(`class-live-${classId}`, { config: { broadcast: { self: false }, presence: { key: me.id } } });
    live.channel = channel;

    const send = (event, payload) => channel.send({ type: "broadcast", event, payload });

    channel.on("presence", { event: "sync" }, () => {
      const st = channel.presenceState();
      live.online = Object.values(st).map((arr) => arr[0]).filter((p) => p.id !== me.id);
      drawOnline();
    });
    channel.on("presence", { event: "join" }, ({ newPresences }) => {
      // bring a late-joining student up to date
      if (isTeacher() && live.prompt && newPresences.some((p) => p.role === "student")) send("prompt", live.prompt);
    });

    if (isTeacher()) {
      channel.on("broadcast", { event: "answer" }, ({ payload }) => {
        if (!live.prompt || payload.promptId !== live.prompt.id) return;
        live.answers = live.answers.filter((a) => a.userId !== payload.userId).concat(payload);
        drawAnswers();
      });
    } else {
      channel.on("broadcast", { event: "prompt" }, ({ payload }) => {
        if (live.prompt?.id !== payload.id) { live.feedback = null; live.myAnswer = null; }
        live.prompt = payload;
        drawStudentStage();
        if (payload.type === "say") speak(payload.english.replace(/_+/g, "something"));
      });
      channel.on("broadcast", { event: "clear" }, () => { live.prompt = null; live.feedback = null; drawStudentStage(); });
      channel.on("broadcast", { event: "feedback" }, ({ payload }) => {
        if (payload.userId !== me.id || payload.promptId !== live.prompt?.id) return;
        live.feedback = payload;
        drawStudentStage();
      });
    }

    channel.subscribe(async (status) => {
      if (status === "SUBSCRIBED") await channel.track({ id: me.id, name: me.name, role: me.role });
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") toast("Live connection problem. Check your internet and reopen this page.", true);
    });

    $app.innerHTML = `<a class="crumb" href="#/class/${classId}">← Leave live session</a>
      <div class="spread"><h1>🔴 Live: ${h(cls.name)}</h1><div id="online" class="small muted"></div></div>
      ${isTeacher() ? `
        <div class="card"><div class="small muted">Student's screen is showing:</div><div id="stage" class="live-stage"></div>
          <div class="row" style="justify-content:center"><button id="clear">Clear screen</button></div></div>
        <div class="card"><h3>Answers</h3><div id="answers"></div></div>
        <div class="card"><h3>Send something</h3>
          <div class="field"><label for="ptype">Type</label>
            <select id="ptype"><option value="say">Say this sentence (student repeats aloud)</option>
              <option value="translate">Translate Marathi → English (student types)</option>
              <option value="question">Ask a question (student types an answer)</option></select></div>
          <div class="grid" style="grid-template-columns:1fr 1fr">
            <div class="field"><label for="pmr">Marathi</label><input id="pmr" class="mr" /></div>
            <div class="field"><label for="pen">English</label><input id="pen" /></div>
          </div>
          <p class="small muted" id="phint"></p>
          <button class="primary" id="psend">Send to student</button>
        </div>
        ${lessons.length ? `<div class="card"><h3>Quick send from a lesson</h3>
          <select id="plesson">${lessons.map((l, i) => `<option value="${i}">${h(l.title)}</option>`).join("")}</select>
          <div id="litems" style="margin-top:8px"></div></div>` : ""}
      ` : `
        <div class="card"><div id="stage" class="live-stage"></div></div>
      `}`;

    function drawOnline() {
      const el = $("#online");
      if (!el) return;
      const others = live.online;
      el.innerHTML = others.length
        ? others.map((p) => `<span class="row" style="display:inline-flex;gap:6px"><span class="online-dot on"></span>${h(p.name)}</span>`).join(" ")
        : `<span class="row" style="display:inline-flex;gap:6px"><span class="online-dot"></span>${isTeacher() ? "Waiting for student to join…" : "Waiting for teacher…"}</span>`;
    }

    function promptView(p) {
      if (!p) return `<div class="muted">Nothing on screen yet.</div>`;
      if (p.type === "say") return `<div class="small muted">Say this out loud</div><div class="big">${h(p.english)}</div>${p.marathi ? `<div class="mr muted">${h(p.marathi)}</div>` : ""}`;
      if (p.type === "translate") return `<div class="small muted">Translate into English</div><div class="mr big">${h(p.marathi)}</div>`;
      return `<div class="small muted">Answer the question</div><div class="big">${h(p.english)}</div>${p.marathi ? `<div class="mr muted">${h(p.marathi)}</div>` : ""}`;
    }

    // ── teacher UI
    if (isTeacher()) {
      const hints = {
        say: "Student sees the English (and Marathi) with a Listen button, then taps \"I said it\".",
        translate: "Student sees the Marathi and types the English. Fill English with the expected answer to auto-check.",
        question: "Student sees your English question and types a reply. You mark it right or wrong.",
      };
      const drawStage = () => { $("#stage").innerHTML = promptView(live.prompt); };
      const updateHint = () => { $("#phint").textContent = hints[$("#ptype").value]; };
      updateHint();
      $("#ptype").addEventListener("change", updateHint);

      function pushPrompt(p) {
        live.prompt = { id: uid(), ...p };
        live.answers = [];
        send("prompt", live.prompt);
        drawStage();
        drawAnswers();
      }
      on("#psend", "click", () => {
        const type = $("#ptype").value, english = $("#pen").value.trim(), marathi = $("#pmr").value.trim();
        if (type === "translate" && !marathi) return toast("Add the Marathi sentence to translate.", true);
        if (type !== "translate" && !english) return toast("Add the English sentence.", true);
        pushPrompt({ type, english, marathi });
        $("#pen").value = ""; $("#pmr").value = "";
      });
      on("#clear", "click", () => { live.prompt = null; live.answers = []; send("clear", {}); drawStage(); drawAnswers(); });

      function drawLessonItems() {
        const l = lessons[+$("#plesson").value];
        $("#litems").innerHTML = (l.items || []).map((it, i) => `<div class="answer-row small">
            <div><div class="mr">${h(it.marathi)}</div><b>${h(it.english)}</b></div>
            <div class="row" style="flex-wrap:nowrap"><button data-qsay="${i}">Say</button><button data-qtr="${i}">Translate</button></div></div>`).join("") || `<p class="muted small">No phrases in this lesson.</p>`;
        on("[data-qsay]", "click", (e) => { const it = l.items[+e.currentTarget.dataset.qsay]; pushPrompt({ type: "say", english: it.english, marathi: it.marathi }); });
        on("[data-qtr]", "click", (e) => { const it = l.items[+e.currentTarget.dataset.qtr]; pushPrompt({ type: "translate", english: it.english, marathi: it.marathi }); });
      }
      if (lessons.length) { drawLessonItems(); $("#plesson").addEventListener("change", drawLessonItems); }
      drawStage();
    }

    function drawAnswers() {
      const el = $("#answers");
      if (!el) return;
      if (!live.prompt) return (el.innerHTML = `<p class="muted small">Send something to see answers here.</p>`);
      if (!live.answers.length) return (el.innerHTML = `<p class="muted small">Waiting for an answer…</p>`);
      el.innerHTML = live.answers.map((a) => {
        const auto = live.prompt.type === "translate" && live.prompt.english && !/_{2,}/.test(live.prompt.english) ? isCorrect({ type: "translate", answer: live.prompt.english }, a.text) : null;
        return `<div class="answer-row"><div><b>${h(a.name)}</b><div>${a.done ? "✅ Said it out loud" : h(a.text)}</div>
            ${auto != null ? `<div class="small ${auto ? "result-good" : "result-bad"}">${auto ? "Matches the expected answer" : `Expected: ${h(live.prompt.english)}`}</div>` : ""}</div>
          <div class="row"><button data-fb="${a.userId}:1">👍 Correct</button><button data-fb="${a.userId}:0">Try again</button></div></div>`;
      }).join("");
      on("[data-fb]", "click", (e) => {
        const [userId, ok] = e.currentTarget.dataset.fb.split(":");
        const correct = ok === "1";
        let note = "";
        if (!correct && live.prompt.english && live.prompt.type !== "question") note = `Answer: ${live.prompt.english}`;
        send("feedback", { userId, promptId: live.prompt.id, correct, note });
        toast(correct ? "Sent: Correct" : "Sent: Try again");
      }, el);
    }

    // ── student UI
    function drawStudentStage() {
      const st = $("#stage");
      if (!st || isTeacher()) return;
      const p = live.prompt;
      if (!p) { st.innerHTML = `<div class="muted">Waiting for your teacher to send something…</div>`; return; }
      const fb = live.feedback
        ? `<div class="feedback ${live.feedback.correct ? "good" : "bad"}">${live.feedback.correct ? "👍 Correct! Well done." : "Try again 🙂"}${live.feedback.note ? `<div class="small" style="font-weight:400">${h(live.feedback.note)}</div>` : ""}</div>`
        : "";
      if (p.type === "say") {
        st.innerHTML = `${promptView(p)}
          <div class="row" style="justify-content:center"><button id="listen">🔊 Listen</button><button class="primary" id="done">I said it</button></div>${fb}`;
        on("#listen", "click", () => speak(p.english.replace(/_+/g, "something")), st);
        on("#done", "click", () => { send("answer", { promptId: p.id, userId: me.id, name: me.name, done: true, text: "" }); toast("Sent to teacher"); }, st);
      } else {
        st.innerHTML = `${promptView(p)}
          <form id="ansform" class="row" style="justify-content:center;flex-wrap:nowrap;max-width:520px;margin:0 auto;width:100%">
            <input id="ans" placeholder="Type your answer in English" autocomplete="off" value="${h(live.myAnswer || "")}" />
            <button class="primary">Send</button></form>${fb}`;
        on("#ansform", "submit", (e) => {
          e.preventDefault();
          const text = $("#ans").value.trim();
          if (!text) return;
          live.myAnswer = text;
          live.feedback = null;
          send("answer", { promptId: p.id, userId: me.id, name: me.name, text });
          toast("Sent to teacher");
          drawStudentStage();
        }, st);
        if (!live.feedback) $("#ans")?.focus();
      }
    }

    drawOnline();
    drawAnswers();
    drawStudentStage();
  }


  /* ───────────── Excel practice ───────────── */
  async function renderPractice(lessonId) {
    const l = await q(sb.from("lessons").select("id,title,class_id,practice").eq("id", lessonId).single());
    const pr = l.practice;
    if (!pr) {
      $app.innerHTML = `<a class="crumb" href="#/lesson/${lessonId}">← Back to lesson</a><div class="card empty"><p>This lesson has no practice sheet.</p></div>`;
      return;
    }
    const tasks = pr.tasks || [];
    const starter = pr.starter || { rows: 15, cols: 6, cells: {} };
    const me = state.profile;
    $("main").classList.add("wide");

    $app.innerHTML = `<a class="crumb" href="#/lesson/${lessonId}">← Back to lesson</a>
      <div class="spread"><h1>🧮 ${h(l.title)}</h1>
        ${isTeacher() ? `<div class="row"><label for="viewas" class="small muted" style="margin:0">Showing</label>
          <select id="viewas" style="width:auto;max-width:260px"><option value="me">My sheet (try it yourself)</option></select></div>` : ""}</div>
      <div class="practice">
        <div><div id="sheet"></div><div class="row" style="margin-top:10px" id="sheetbtns"></div>
          <p class="small muted">Tips: type in a cell and press Enter · double-click a cell to change it · Ctrl+Z undo · drag the small green square to copy a formula · right-click a row number to insert a row.</p></div>
        <div class="card tasks"><div class="spread"><h3 style="margin:0">Tasks</h3><span id="pcount" class="small muted"></span></div>
          <div class="progress"><div id="pbar" style="width:0"></div></div><div id="tasklist"></div></div>
      </div>`;

    let celebrated = false;
    function drawTasks(data, allowCelebrate) {
      const results = tasks.map((t) => { try { return SheetKit.checkTask(data, t); } catch (_) { return false; } });
      const done = results.filter(Boolean).length;
      $("#pcount").textContent = `${done} / ${tasks.length} done`;
      $("#pbar").style.width = pct(done, tasks.length) + "%";
      $("#tasklist").innerHTML = tasks.map((t, i) => `<div class="task ${results[i] ? "done" : ""}"><div class="tick">${results[i] ? "✅" : "⬜"}</div>
          <div><div class="en">${i + 1}. ${h(t.en)}</div>${t.mr ? `<div class="mr">${h(t.mr)}</div>` : ""}${t.hint ? `<div class="small muted">💡 ${h(t.hint)}</div>` : ""}</div></div>`).join("")
        + (tasks.length && done === tasks.length ? `<div class="feedback good" style="margin-top:10px">🎉 All tasks done! शाब्बास!</div>` : "");
      if (allowCelebrate && tasks.length && done === tasks.length && !celebrated) { celebrated = true; toast("🎉 All tasks done!"); }
      if (done < tasks.length) celebrated = false;
      return done;
    }

    const channel = sb.channel(`practice-${lessonId}`, { config: { broadcast: { self: false } } });
    live = { channel };
    const handlers = { sheet: () => {}, ping: () => {} };
    channel.on("broadcast", { event: "sheet" }, ({ payload }) => handlers.sheet(payload));
    channel.on("broadcast", { event: "ping" }, ({ payload }) => handlers.ping(payload));
    const send = (event, payload) => channel.send({ type: "broadcast", event, payload });

    if (!isTeacher()) {
      const { data: prog } = await sb.from("practice_progress").select("*").eq("lesson_id", lessonId).eq("student_id", me.id).maybeSingle();
      const initial = prog?.sheet?.cells ? prog.sheet : starter;
      let saveTimer;
      const save = (data, done) => {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(async () => {
          const { error } = await sb.from("practice_progress").upsert({ lesson_id: lessonId, student_id: me.id, sheet: data, done, total: tasks.length, updated_at: new Date().toISOString() });
          if (error) toast("Couldn't save your work: " + error.message, true);
        }, 700);
      };
      const onChange = (data) => {
        const done = drawTasks(data, true);
        save(data, done);
        send("sheet", { userId: me.id, sheet: data, done });
      };
      const sheet = new MiniSheet($("#sheet"), { data: initial, onChange, onMessage: (m) => toast(m) });
      celebrated = drawTasks(sheet.getData()) === tasks.length;
      $("#sheetbtns").innerHTML = `<button id="reset">Start over</button><span class="small muted">Your work saves by itself.</span>`;
      on("#reset", "click", () => {
        if (!confirm("Clear your sheet and start this practice again?")) return;
        sheet.setData(starter);
        onChange(sheet.getData());
      });
      handlers.ping = () => send("sheet", { userId: me.id, sheet: sheet.getData() });
      channel.subscribe();
      return;
    }

    // ── teacher
    const [members, progress] = await Promise.all([
      q(sb.from("class_members").select("student_id, profiles(name)").eq("class_id", l.class_id)),
      q(sb.from("practice_progress").select("*").eq("lesson_id", lessonId)),
    ]);
    const sel = $("#viewas");
    members.forEach((m) => {
      const p = progress.find((x) => x.student_id === m.student_id);
      sel.insertAdjacentHTML("beforeend", `<option value="${m.student_id}">${h(m.profiles?.name || "Student")}${p ? ` — ${p.done}/${p.total}` : " — not started"}</option>`);
    });
    let mine = starter, current = "me", sheet = null;

    function show(who) {
      current = who;
      if (who === "me") {
        sheet = new MiniSheet($("#sheet"), { data: mine, onChange: (d) => { mine = d; drawTasks(d); }, onMessage: (m) => toast(m) });
        drawTasks(sheet.getData());
        $("#sheetbtns").innerHTML = `<button id="savestarter">Save as starting sheet for students</button><button id="resetmine">Reset to starting sheet</button>`;
        on("#savestarter", "click", async () => {
          if (!confirm("Students who haven't started will begin with this sheet. Students who already started keep their own work. Continue?")) return;
          await q(sb.from("lessons").update({ practice: { ...pr, starter: mine } }).eq("id", lessonId));
          pr.starter = mine;
          toast("Starting sheet saved");
        });
        on("#resetmine", "click", () => { mine = pr.starter || starter; show("me"); });
      } else {
        const p = progress.find((x) => x.student_id === who);
        sheet = new MiniSheet($("#sheet"), { data: p?.sheet?.cells ? p.sheet : starter, readOnly: true });
        drawTasks(sheet.getData());
        $("#sheetbtns").innerHTML = `<span class="small muted" id="livestate">${p ? `Last saved ${fmtDate(p.updated_at)}. Waiting for live updates…` : "She hasn't started yet. Her sheet will appear here live when she does."}</span>`;
        send("ping", {});
      }
    }
    handlers.sheet = (payload) => {
      const p = progress.find((x) => x.student_id === payload.userId);
      if (p) p.sheet = payload.sheet; else progress.push({ student_id: payload.userId, sheet: payload.sheet, updated_at: new Date().toISOString() });
      if (payload.userId !== current || !sheet) return;
      sheet.setData(payload.sheet);
      drawTasks(payload.sheet);
      const ls = $("#livestate");
      if (ls) ls.innerHTML = `<span class="live-pill">● LIVE</span> Updating as she works`;
    };
    sel.addEventListener("change", () => show(sel.value));
    channel.subscribe((status) => { if (status === "SUBSCRIBED" && current !== "me") send("ping", {}); });
    // open a student's sheet straight away if there's exactly one
    if (members.length === 1) { sel.value = members[0].student_id; show(sel.value); } else show("me");
  }

  /* ───────────── router ───────────── */
  async function route() {
    stopLive();
    $("main").classList.remove("wide");
    renderUserbox();
    if (!state.session) return renderAuth();
    if (!state.profile) {
      $app.innerHTML = `<div class="card auth-box"><h1>Almost there</h1><p class="muted">Your profile wasn't found. Make sure schema.sql has been run in Supabase, then tap Refresh.</p>
        <div class="row"><button class="primary" id="retry">Refresh</button><button id="so2">Sign out</button></div></div>`;
      on("#retry", "click", async () => { await loadProfile(); route(); });
      on("#so2", "click", async () => { await sb.auth.signOut(); location.hash = "#/"; });
      return;
    }
    const [page, id, sub] = location.hash.replace(/^#\/?/, "").split("/");
    $app.innerHTML = `<p class="muted center">Loading…</p>`;
    try {
      if (page === "class" && id) return await renderClass(id, ["lessons", "tests", "students"].includes(sub) ? sub : "lessons");
      if (page === "lesson" && id) return await renderLesson(id, sub === "edit");
      if (page === "test" && id && sub === "edit" && isTeacher()) return await renderTestEdit(id);
      if (page === "test" && id) return await renderTestTake(id);
      if (page === "results" && id && isTeacher()) return await renderResults(id);
      if (page === "live" && id) return await renderLive(id);
      if (page === "practice" && id) return await renderPractice(id);
      return await renderHome();
    } catch (e) {
      console.error(e);
      $app.innerHTML = `<div class="card empty"><p>Couldn't load this page.</p><a class="btn" href="#/">Go to home</a></div>`;
    }
  }

  window.addEventListener("hashchange", route);

  // Supabase advises not to await its own calls inside this callback, so work is deferred.
  sb.auth.onAuthStateChange((event, session) => {
    const changedUser = state.session?.user?.id !== session?.user?.id;
    state.session = session;
    if (event === "INITIAL_SESSION" || changedUser) {
      setTimeout(async () => { await loadProfile(); route(); }, 0);
    }
  });
})();

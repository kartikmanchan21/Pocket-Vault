import { auth, db } from "./firebase-config.js";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  deleteUser,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  doc,
  setDoc,
  deleteDoc,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

let currentUser = null;
let unsubscribeDoc = null;
let isSignUp = false;
let editingBucket = null;
let pendingAvatarData = null;

let appState = {
  profile: { name: "", avatar: "👤" },
  settings: { resetDay: 1, lastResetCycle: "" },
  wallets: { upi: 0, cash: 0, emergencyStash: 0 },
  goals: [],
  ious: [],
  expenses: []
};

const fmt = (n) => "₹" + Math.round(Number(n || 0)).toLocaleString("en-IN");

// THEME (OLED DARK / CRISP LIGHT)
function applyTheme(theme) {
  const isLight = theme === "light";
  document.body.classList.toggle("light-mode", isLight);
  localStorage.setItem("pv-theme", isLight ? "light" : "dark");
  const icon = isLight ? "🌙" : "☀️";
  document.getElementById("theme-toggle-btn").textContent = icon;
  document.getElementById("auth-theme-btn").textContent = icon;
  document.getElementById("meta-theme-color").setAttribute("content", isLight ? "#f4f5f7" : "#000000");
}

applyTheme(localStorage.getItem("pv-theme") || "dark");

["theme-toggle-btn", "auth-theme-btn"].forEach((id) => {
  document.getElementById(id).addEventListener("click", () => {
    const next = document.body.classList.contains("light-mode") ? "dark" : "light";
    applyTheme(next);
  });
});

function getActiveCycleKey(resetDay = 1) {
  const now = new Date();
  let year = now.getFullYear();
  let month = now.getMonth() + 1;
  if (now.getDate() < resetDay) {
    month -= 1;
    if (month === 0) { month = 12; year -= 1; }
  }
  return `${year}-${String(month).padStart(2, "0")}`;
}

function getDaysRemainingInCycle(resetDay = 1) {
  const now = new Date();
  let nextReset = new Date(now.getFullYear(), now.getMonth(), resetDay);
  if (now.getDate() >= resetDay) {
    nextReset = new Date(now.getFullYear(), now.getMonth() + 1, resetDay);
  }
  const diff = Math.ceil((nextReset - now) / (1000 * 60 * 60 * 24));
  return Math.max(1, diff);
}

// AUTH FLOW & PASSWORD RESET
const authForm = document.getElementById("auth-form");
const toggleAuthBtn = document.getElementById("toggle-auth-mode");
const authSubmitBtn = document.getElementById("auth-submit-btn");
const authHeading = document.getElementById("auth-heading");
const passwordInput = document.getElementById("auth-password");
const authError = document.getElementById("auth-error");
const authInfo = document.getElementById("auth-info");

function formatAuthError(err) {
  const code = err?.code || "";
  if (code === "auth/operation-not-allowed") {
    return "Email/Password login is disabled in Firebase Console → Authentication → Sign-in method.";
  }
  if (code === "auth/unauthorized-domain") {
    return "Add kartikmanchan21.github.io in Firebase Console → Authentication → Settings → Authorized domains.";
  }
  if (code === "auth/email-already-in-use") {
    return "This email already has an account. Switch to Sign In below.";
  }
  if (code === "auth/weak-password") {
    return "Password must be at least 6 characters.";
  }
  if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found") {
    return "Invalid email or password (or click 'New here? Create an account' first).";
  }
  return (err?.message || "Authentication failed.").replace("Firebase: ", "");
}

toggleAuthBtn.addEventListener("click", () => {
  isSignUp = !isSignUp;
  authHeading.textContent = isSignUp ? "Create Account" : "Sign In";
  authSubmitBtn.textContent = isSignUp ? "Create Account" : "Sign In";
  passwordInput.setAttribute("autocomplete", isSignUp ? "new-password" : "current-password");
  toggleAuthBtn.textContent = isSignUp ? "Already have an account? Sign In" : "New here? Create an account";
  authError.classList.add("hidden");
  authInfo.classList.add("hidden");
});

document.getElementById("forgot-password-btn").addEventListener("click", async () => {
  authError.classList.add("hidden");
  authInfo.classList.add("hidden");
  const email = document.getElementById("auth-email").value.trim();
  if (!email) {
    authError.textContent = "Type your email address above first, then click Forgot password.";
    authError.classList.remove("hidden");
    return;
  }
  try {
    await sendPasswordResetEmail(auth, email);
    authInfo.textContent = `Password reset link sent to ${email} (check Spam if not in Inbox).`;
    authInfo.classList.remove("hidden");
  } catch (err) {
    authError.textContent = formatAuthError(err);
    authError.classList.remove("hidden");
  }
});

authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  authError.classList.add("hidden");
  authInfo.classList.add("hidden");
  const email = document.getElementById("auth-email").value.trim();
  const password = passwordInput.value;

  if (!email || password.length < 6) {
    authError.textContent = "Enter a valid email and at least 6 characters for password.";
    authError.classList.remove("hidden");
    return;
  }

  authSubmitBtn.disabled = true;
  const originalLabel = authSubmitBtn.textContent;
  authSubmitBtn.textContent = isSignUp ? "Creating..." : "Signing in...";

  try {
    if (isSignUp) {
      await createUserWithEmailAndPassword(auth, email, password);
    } else {
      await signInWithEmailAndPassword(auth, email, password);
    }
  } catch (err) {
    authError.textContent = formatAuthError(err);
    authError.classList.remove("hidden");
  } finally {
    authSubmitBtn.disabled = false;
    authSubmitBtn.textContent = originalLabel;
  }
});

onAuthStateChanged(auth, (user) => {
  currentUser = user;
  if (user) {
    document.getElementById("auth-screen").classList.remove("active");
    document.getElementById("auth-screen").classList.add("hidden");
    document.getElementById("app-shell").classList.remove("hidden");
    startFirestoreSync(user.uid);
  } else {
    if (unsubscribeDoc) unsubscribeDoc();
    document.getElementById("app-shell").classList.add("hidden");
    document.getElementById("auth-screen").classList.remove("hidden");
    document.getElementById("auth-screen").classList.add("active");
  }
});

// REAL-TIME FIRESTORE SYNC
function startFirestoreSync(uid) {
  const userRef = doc(db, "users", uid);
  unsubscribeDoc = onSnapshot(
    userRef,
    async (snap) => {
      if (!snap.exists()) {
        const initialCycle = getActiveCycleKey(1);
        appState.settings.lastResetCycle = initialCycle;
        await setDoc(userRef, appState);
        openResetModal();
        return;
      }

      appState = {
        ...appState,
        ...snap.data(),
        profile: { name: "", avatar: "👤", ...(snap.data().profile || {}) }
      };
      checkCycleReset();
      renderUI();
    },
    (err) => {
      if (currentUser) alert("Firestore sync error: " + err.message);
    }
  );
}

async function saveState() {
  if (!currentUser) return;
  const userRef = doc(db, "users", currentUser.uid);
  await setDoc(userRef, appState, { merge: true });
}

// PROFILE CUSTOMIZATION, PASSWORD RESET & DELETE ACCOUNT
function renderAvatarElement(el, avatarVal) {
  if (avatarVal && avatarVal.startsWith("data:image")) {
    el.innerHTML = `<img src="${avatarVal}" alt="Profile" />`;
  } else {
    el.textContent = avatarVal || "👤";
  }
}

document.getElementById("open-profile-btn").addEventListener("click", () => {
  const prof = appState.profile || { name: "", avatar: "👤" };
  pendingAvatarData = prof.avatar || "👤";
  document.getElementById("profile-email-label").textContent = currentUser?.email || "";
  document.getElementById("profile-name-input").value = prof.name || "";
  renderAvatarElement(document.getElementById("profile-preview-avatar"), pendingAvatarData);
  document.getElementById("profile-modal").classList.remove("hidden");
});

document.querySelectorAll(".emoji-opt").forEach((btn) => {
  btn.addEventListener("click", () => {
    pendingAvatarData = btn.dataset.emoji;
    renderAvatarElement(document.getElementById("profile-preview-avatar"), pendingAvatarData);
  });
});

document.getElementById("remove-pfp-btn").addEventListener("click", () => {
  pendingAvatarData = "👤";
  renderAvatarElement(document.getElementById("profile-preview-avatar"), pendingAvatarData);
});

// Resize uploaded photo to 160x160 JPEG so it stores cleanly in Firestore
document.getElementById("pfp-upload-input").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const size = 160;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      const minSide = Math.min(img.width, img.height);
      const sx = (img.width - minSide) / 2;
      const sy = (img.height - minSide) / 2;
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
      pendingAvatarData = canvas.toDataURL("image/jpeg", 0.8);
      renderAvatarElement(document.getElementById("profile-preview-avatar"), pendingAvatarData);
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
});

document.getElementById("save-profile-btn").addEventListener("click", async () => {
  appState.profile = {
    name: document.getElementById("profile-name-input").value.trim(),
    avatar: pendingAvatarData || "👤"
  };
  closeModals();
  await saveState();
});

document.getElementById("profile-reset-pass-btn").addEventListener("click", async () => {
  if (!currentUser?.email) return;
  try {
    await sendPasswordResetEmail(auth, currentUser.email);
    alert(`Password reset link sent to ${currentUser.email}! Check your Inbox or Spam folder.`);
  } catch (err) {
    alert("Error sending reset email: " + err.message);
  }
});

document.getElementById("delete-account-btn").addEventListener("click", async () => {
  if (!currentUser) return;
  const confirmed = confirm(
    "Are you sure you want to permanently delete your PocketVault account and all saved expenses, goals, and IOUs? This cannot be undone."
  );
  if (!confirmed) return;

  try {
    const uid = currentUser.uid;
    if (unsubscribeDoc) unsubscribeDoc();
    await deleteDoc(doc(db, "users", uid));
    await deleteUser(currentUser);
    closeModals();
    alert("Your account and data have been permanently deleted.");
  } catch (err) {
    if (err.code === "auth/requires-recent-login") {
      alert("For security, please Log Out and Sign In again right before deleting your account.");
    } else {
      alert("Could not delete account: " + err.message);
    }
  }
});

// CYCLE RESET CHECK
function checkCycleReset() {
  const resetDay = Number(appState.settings?.resetDay || 1);
  const currentCycle = getActiveCycleKey(resetDay);
  if (appState.settings.lastResetCycle !== currentCycle) {
    openResetModal();
  }
}

function openResetModal() {
  const activeTotal = Number(appState.wallets.upi || 0) + Number(appState.wallets.cash || 0);
  document.getElementById("reset-prev-bal").textContent = fmt(activeTotal);
  document.getElementById("reset-modal").classList.remove("hidden");
}

document.getElementById("confirm-reset-btn").addEventListener("click", async () => {
  const mode = document.getElementById("reset-mode").value;
  const addUpi = Number(document.getElementById("reset-upi-add").value || 0);
  const addCash = Number(document.getElementById("reset-cash-add").value || 0);
  const resetDay = Number(appState.settings?.resetDay || 1);

  if (mode === "wipe") {
    appState.wallets.upi = addUpi;
    appState.wallets.cash = addCash;
  } else {
    appState.wallets.upi = Number(appState.wallets.upi || 0) + addUpi;
    appState.wallets.cash = Number(appState.wallets.cash || 0) + addCash;
  }

  appState.settings.lastResetCycle = getActiveCycleKey(resetDay);
  document.getElementById("reset-modal").classList.add("hidden");
  await saveState();
});

// CORE SAFE-TO-SPEND MATH & RENDER
function renderUI() {
  const upi = Number(appState.wallets.upi || 0);
  const cash = Number(appState.wallets.cash || 0);
  const stash = Number(appState.wallets.emergencyStash || 0);
  const activeTotal = upi + cash;

  const lockedGoalsTotal = (appState.goals || []).reduce((sum, g) => sum + Number(g.target || 0), 0);
  const activeIousTotal = (appState.ious || []).reduce((sum, i) => sum + Number(i.amount || 0), 0);

  const safeToSpend = activeTotal - lockedGoalsTotal - activeIousTotal;
  const resetDay = Number(appState.settings?.resetDay || 1);
  const daysLeft = getDaysRemainingInCycle(resetDay);
  const dailySafe = Math.max(0, Math.floor(safeToSpend / daysLeft));

  const profName = appState.profile?.name;
  document.getElementById("user-greeting").textContent = profName ? `Hey, ${profName}` : "Safe to Spend";
  renderAvatarElement(document.getElementById("header-avatar"), appState.profile?.avatar || "👤");

  document.getElementById("cycle-label").textContent = `Cycle: ${appState.settings.lastResetCycle} (Resets ${resetDay}th)`;
  document.getElementById("safe-to-spend-val").textContent = fmt(safeToSpend);
  document.getElementById("safe-to-spend-val").style.color = safeToSpend < 0 ? "var(--red)" : "var(--text)";
  document.getElementById("daily-safe-pill").textContent = `${fmt(dailySafe)}/day (${daysLeft}d left)`;

  document.getElementById("total-active-val").textContent = fmt(activeTotal);
  document.getElementById("total-goals-val").textContent = `-${fmt(lockedGoalsTotal)}`;
  document.getElementById("total-ious-val").textContent = `-${fmt(activeIousTotal)}`;

  document.getElementById("upi-val").textContent = fmt(upi);
  document.getElementById("cash-val").textContent = fmt(cash);
  document.getElementById("stash-val").textContent = fmt(stash);

  renderExpenses();
  renderGoals();
  renderIOUs();
  populateCycleFilter();
  renderHistory();
}

function renderExpenses() {
  const list = document.getElementById("expense-list");
  list.innerHTML = "";
  const activeCycle = appState.settings.lastResetCycle;
  const currentCycleExpenses = (appState.expenses || []).filter(
    (exp) => !exp.cycle || exp.cycle === activeCycle
  );

  if (currentCycleExpenses.length === 0) {
    list.innerHTML = `<li class="empty-state">No expenses logged in this cycle yet.</li>`;
    return;
  }

  currentCycleExpenses.slice().reverse().forEach((exp) => {
    const li = document.createElement("li");
    li.className = "list-item";
    li.innerHTML = `
      <div class="item-meta">
        <span class="item-title">${exp.title}</span>
        <span class="item-sub">${exp.source.toUpperCase()} • ${exp.date}</span>
      </div>
      <div class="item-right">
        <strong class="money-val text-red">-${fmt(exp.amount)}</strong>
        <button class="del-btn" onclick="deleteExpense('${exp.id}')">✕</button>
      </div>
    `;
    list.appendChild(li);
  });
}

function renderGoals() {
  const list = document.getElementById("goal-list");
  list.innerHTML = "";
  if ((appState.goals || []).length === 0) {
    list.innerHTML = `<li class="empty-state">No active goal locks. Lock money for a movie or outing above!</li>`;
    return;
  }

  appState.goals.forEach((g) => {
    const li = document.createElement("li");
    li.className = "list-item";
    li.innerHTML = `
      <div class="item-meta">
        <span class="item-title">🎯 ${g.title}</span>
        <span class="item-sub">Locked: <span class="money-val">${fmt(g.target)}</span></span>
      </div>
      <div class="item-right">
        <button class="action-pill" onclick="spendGoal('${g.id}')">Spend Goal</button>
        <button class="del-btn" onclick="unlockGoal('${g.id}')">✕</button>
      </div>
    `;
    list.appendChild(li);
  });
}

function renderIOUs() {
  const list = document.getElementById("iou-list");
  list.innerHTML = "";
  if ((appState.ious || []).length === 0) {
    list.innerHTML = `<li class="empty-state">All settled! No pending lent or borrowed records.</li>`;
    return;
  }

  appState.ious.forEach((iou) => {
    const isLent = iou.type === "lent";
    const li = document.createElement("li");
    li.className = "list-item";
    li.innerHTML = `
      <div class="item-meta">
        <span class="item-title">${isLent ? "↗ Lent to" : "↙ Borrowed from"} ${iou.person}</span>
        <span class="item-sub">${iou.note || "No note"} • Deducted <span class="money-val">${fmt(iou.amount)}</span></span>
      </div>
      <div class="item-right">
        <button class="action-pill" onclick="settleIOU('${iou.id}')">Settle</button>
      </div>
    `;
    list.appendChild(li);
  });
}

// HISTORY FILTER & EXPORT
function populateCycleFilter() {
  const select = document.getElementById("hist-cycle-filter");
  const previousSelection = select.value;
  const cycles = new Set([appState.settings.lastResetCycle]);
  (appState.expenses || []).forEach((exp) => {
    if (exp.cycle) cycles.add(exp.cycle);
  });

  select.innerHTML = `<option value="all">All Cycles</option>`;
  Array.from(cycles).sort().reverse().forEach((c) => {
    const opt = document.createElement("option");
    opt.value = c;
    opt.textContent = c === appState.settings.lastResetCycle ? `${c} (Current)` : c;
    select.appendChild(opt);
  });

  if ([...select.options].some((o) => o.value === previousSelection)) {
    select.value = previousSelection;
  }
}

function getFilteredExpenses() {
  const query = document.getElementById("hist-search").value.trim().toLowerCase();
  const sourceFilter = document.getElementById("hist-source-filter").value;
  const cycleFilter = document.getElementById("hist-cycle-filter").value;

  return (appState.expenses || []).filter((exp) => {
    const matchesSearch = !query || exp.title.toLowerCase().includes(query);
    const matchesSource = sourceFilter === "all" || exp.source === sourceFilter;
    const expCycle = exp.cycle || appState.settings.lastResetCycle;
    const matchesCycle = cycleFilter === "all" || expCycle === cycleFilter;
    return matchesSearch && matchesSource && matchesCycle;
  });
}

function renderHistory() {
  const list = document.getElementById("history-list");
  list.innerHTML = "";
  const filtered = getFilteredExpenses();
  const total = filtered.reduce((sum, exp) => sum + Number(exp.amount || 0), 0);

  document.getElementById("filtered-total-pill").textContent = `Total: ${fmt(total)}`;

  if (filtered.length === 0) {
    list.innerHTML = `<li class="empty-state">No transactions match your current filters.</li>`;
    return;
  }

  filtered.slice().reverse().forEach((exp) => {
    const li = document.createElement("li");
    li.className = "list-item";
    li.innerHTML = `
      <div class="item-meta">
        <span class="item-title">${exp.title}</span>
        <span class="item-sub">${exp.source.toUpperCase()} • ${exp.date} • Cycle ${exp.cycle || appState.settings.lastResetCycle}</span>
      </div>
      <div class="item-right">
        <strong class="money-val text-red">-${fmt(exp.amount)}</strong>
        <button class="del-btn" onclick="deleteExpense('${exp.id}')">✕</button>
      </div>
    `;
    list.appendChild(li);
  });
}

["hist-search", "hist-source-filter", "hist-cycle-filter"].forEach((id) => {
  document.getElementById(id).addEventListener("input", renderHistory);
});

function triggerDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

document.getElementById("export-csv-btn").addEventListener("click", () => {
  const rows = getFilteredExpenses();
  const header = ["Date", "Cycle", "Title", "Bucket", "Amount (INR)"];
  const csvLines = [
    header.join(","),
    ...rows.map((r) => [
      `"${r.date}"`,
      `"${r.cycle || appState.settings.lastResetCycle}"`,
      `"${String(r.title).replace(/"/g, '""')}"`,
      `"${r.source}"`,
      r.amount
    ].join(","))
  ];
  const dateTag = new Date().toISOString().slice(0, 10);
  triggerDownload(`pocketvault-expenses-${dateTag}.csv`, csvLines.join("\n"), "text/csv;charset=utf-8;");
});

document.getElementById("export-json-btn").addEventListener("click", () => {
  const backupPayload = {
    exportedAt: new Date().toISOString(),
    app: "PocketVault",
    data: appState
  };
  const dateTag = new Date().toISOString().slice(0, 10);
  triggerDownload(`pocketvault-backup-${dateTag}.json`, JSON.stringify(backupPayload, null, 2), "application/json");
});

// RESTORE JSON BACKUP
document.getElementById("import-json-input").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (event) => {
    try {
      const parsed = JSON.parse(event.target.result);
      const restored = parsed.data ? parsed.data : parsed;
      if (!restored.wallets || !restored.settings) {
        alert("Invalid PocketVault backup file.");
        return;
      }
      appState = { ...appState, ...restored };
      await saveState();
      closeModals();
      alert("Backup restored successfully!");
    } catch {
      alert("Could not parse JSON backup file.");
    }
  };
  reader.readAsText(file);
});

// ADD EXPENSE & QUICK CHIPS
async function logExpense(title, amount, source) {
  appState.wallets[source] = Math.max(0, Number(appState.wallets[source] || 0) - amount);
  appState.expenses.push({
    id: "e_" + Date.now(),
    title,
    amount,
    source,
    cycle: appState.settings.lastResetCycle,
    date: new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
  });
  await saveState();
}

document.getElementById("expense-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = document.getElementById("exp-title").value.trim();
  const amount = Number(document.getElementById("exp-amount").value);
  const source = document.getElementById("exp-source").value;
  if (!title || amount <= 0) return;
  e.target.reset();
  await logExpense(title, amount, source);
});

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    logExpense(chip.dataset.title, Number(chip.dataset.amt), chip.dataset.src);
  });
});

window.deleteExpense = async (id) => {
  const exp = appState.expenses.find((x) => x.id === id);
  if (exp) {
    appState.wallets[exp.source] = Number(appState.wallets[exp.source] || 0) + Number(exp.amount);
    appState.expenses = appState.expenses.filter((x) => x.id !== id);
    await saveState();
  }
};

// GOALS (INSTANT LOCK)
document.getElementById("goal-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = document.getElementById("goal-title").value.trim();
  const target = Number(document.getElementById("goal-amount").value);
  if (!title || target <= 0) return;
  appState.goals.push({ id: "g_" + Date.now(), title, target });
  e.target.reset();
  await saveState();
});

window.spendGoal = async (id) => {
  const goal = appState.goals.find((g) => g.id === id);
  if (!goal) return;
  const source = appState.wallets.upi >= goal.target ? "upi" : "cash";
  appState.goals = appState.goals.filter((g) => g.id !== id);
  await logExpense(`Goal: ${goal.title}`, Number(goal.target), source);
};

window.unlockGoal = async (id) => {
  appState.goals = appState.goals.filter((g) => g.id !== id);
  await saveState();
};

// IOUs (LENT & BORROWED)
document.getElementById("iou-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const type = document.getElementById("iou-type").value;
  const amount = Number(document.getElementById("iou-amount").value);
  const person = document.getElementById("iou-person").value.trim();
  const source = document.getElementById("iou-source").value;
  const note = document.getElementById("iou-note").value.trim();

  if (type === "lent" && source !== "none") {
    appState.wallets[source] = Math.max(0, Number(appState.wallets[source] || 0) - amount);
  }

  appState.ious.push({ id: "i_" + Date.now(), type, amount, person, source, note });
  e.target.reset();
  await saveState();
});

window.settleIOU = async (id) => {
  const iou = appState.ious.find((x) => x.id === id);
  if (!iou) return;
  if (iou.type === "lent" && iou.source !== "none") {
    appState.wallets[iou.source] = Number(appState.wallets[iou.source] || 0) + Number(iou.amount);
  } else if (iou.type === "borrowed" && iou.source !== "none") {
    appState.wallets[iou.source] = Math.max(0, Number(appState.wallets[iou.source] || 0) - Number(iou.amount));
  }
  appState.ious = appState.ious.filter((x) => x.id !== id);
  await saveState();
};

// UI CONTROLS, MODALS & TABS
document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(btn.dataset.tab).classList.add("active");
  });
});

document.getElementById("privacy-toggle-btn").addEventListener("click", () => {
  document.body.classList.toggle("privacy-blur");
});

document.getElementById("peek-stash-btn").addEventListener("click", (e) => {
  e.stopPropagation();
  const el = document.getElementById("stash-val");
  el.classList.toggle("blurred-stash");
  e.target.textContent = el.classList.contains("blurred-stash") ? "Peek" : "Hide";
});

window.openAdjustWallet = (bucket) => {
  editingBucket = bucket;
  const names = { upi: "UPI / Bank", cash: "Wallet Cash", emergencyStash: "Emergency Stash" };
  document.getElementById("wallet-modal-title").textContent = `Update ${names[bucket]}`;
  document.getElementById("wallet-new-val").value = appState.wallets[bucket] || 0;
  document.getElementById("wallet-modal").classList.remove("hidden");
};

document.getElementById("save-wallet-btn").addEventListener("click", async () => {
  if (!editingBucket) return;
  appState.wallets[editingBucket] = Math.max(0, Number(document.getElementById("wallet-new-val").value || 0));
  closeModals();
  await saveState();
});

document.getElementById("settings-btn").addEventListener("click", () => {
  document.getElementById("setting-reset-day").value = appState.settings.resetDay || 1;
  document.getElementById("settings-modal").classList.remove("hidden");
});

document.getElementById("save-settings-btn").addEventListener("click", async () => {
  const day = Math.min(28, Math.max(1, Number(document.getElementById("setting-reset-day").value || 1)));
  appState.settings.resetDay = day;
  closeModals();
  await saveState();
});

document.getElementById("trigger-manual-reset-btn").addEventListener("click", () => {
  closeModals();
  openResetModal();
});

document.getElementById("logout-btn").addEventListener("click", () => {
  closeModals();
  signOut(auth);
});

window.closeModals = () => {
  document.querySelectorAll(".modal").forEach((m) => m.classList.add("hidden"));
};

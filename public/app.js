
const $ = id => document.getElementById(id);

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "حدث خطأ");
  }

  return data;
}

function showPage(page) {
  ["visitorPage", "loginPage", "dashboardPage"].forEach(id => {
    $(id).classList.toggle("hidden", id !== page);
  });
}

function message(id, text, success = false) {
  $(id).textContent = text;
  $(id).style.color = success ? "#38c995" : "#ff8888";
}

// تقديم طلب
$("requestForm").addEventListener("submit", async event => {
  event.preventDefault();

  const button = event.submitter;
  button.disabled = true;

  try {
    const data = await api("/api/requests", {
      method: "POST",
      body: JSON.stringify({
        name: $("visitorName").value,
        phone: $("visitorPhone").value
      })
    });

    message("requestMessage", data.message, true);
    $("requestForm").reset();
  } catch (error) {
    message("requestMessage", error.message);
  } finally {
    button.disabled = false;
  }
});

// فتح تسجيل الإدارة
$("adminOpen").addEventListener("click", () => {
  showPage("loginPage");
});

$("backHome").addEventListener("click", () => {
  showPage("visitorPage");
});

// تسجيل الدخول
$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();

  try {
    await api("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({
        username: $("adminUsername").value,
        password: $("adminPassword").value
      })
    });

    $("loginForm").reset();
    await openDashboard();
  } catch (error) {
    message("loginMessage", error.message);
  }
});

// لوحة التحكم
async function openDashboard() {
  showPage("dashboardPage");
  await Promise.all([loadRequests(), loadSettings()]);
}

async function loadRequests() {
  const list = $("requestsList");
  list.innerHTML = "<p>جاري تحميل الطلبات...</p>";

  try {
    const requests = await api("/api/admin/requests");

    if (!requests.length) {
      list.innerHTML = "<p>لا توجد طلبات حتى الآن.</p>";
      return;
    }

    list.innerHTML = "";

    requests.forEach(request => {
      const card = document.createElement("article");
      card.className = "request-card";

      const title = document.createElement("h3");
      title.textContent = request.name;

      const phone = document.createElement("p");
      phone.textContent = "رقم الجوال: " + request.phone;

      const status = document.createElement("span");
      status.className = "status";

      const statuses = {
        pending: "بانتظار المراجعة",
        accepted: "مقبول",
        rejected: "مرفوض"
      };

      status.textContent = statuses[request.status] || request.status;

      card.append(title, phone, status);

      if (request.status === "pending") {
        const actions = document.createElement("div");
        actions.className = "request-actions";

        const accept = document.createElement("button");
        accept.className = "accept-button";
        accept.textContent = "قبول الطلب";
        accept.addEventListener("click", () =>
          changeStatus(request.id, "accepted")
        );

        const reject = document.createElement("button");
        reject.className = "reject-button";
        reject.textContent = "رفض الطلب";
        reject.addEventListener("click", () =>
          changeStatus(request.id, "rejected")
        );

        actions.append(accept, reject);
        card.append(actions);
      }

      const remove = document.createElement("button");
      remove.className = "delete-button";
      remove.textContent = "حذف الطلب";
      remove.addEventListener("click", () => deleteRequest(request.id));

      card.append(remove);
      list.append(card);
    });
  } catch (error) {
    list.textContent = error.message;
  }
}

async function changeStatus(id, status) {
  const action = status === "accepted" ? "قبول" : "رفض";

  if (!confirm(`هل أنت متأكد من ${action} الطلب؟`)) return;

  try {
    const result = await api(`/api/admin/requests/${id}/status`, {
      method: "POST",
      body: JSON.stringify({ status })
    });

    if (status === "accepted") {
      if (result.whatsapp === "sent") {
        alert("تم قبول الطلب وإرسال رسالة واتساب.");
      } else if (result.whatsapp === "failed") {
        alert("تم قبول الطلب، لكن تعذر إرسال واتساب.");
      } else {
        alert("تم قبول الطلب. إرسال واتساب لم يُفعّل بعد.");
      }
    }

    await loadRequests();
  } catch (error) {
    alert(error.message);
  }
}

async function deleteRequest(id) {
  if (!confirm("هل تريد حذف هذا الطلب نهائياً؟")) return;

  try {
    await api(`/api/admin/requests/${id}`, {
      method: "DELETE"
    });
    await loadRequests();
  } catch (error) {
    alert(error.message);
  }
}

// تحميل معلومات الحساب
async function loadSettings() {
  try {
    const settings = await api("/api/admin/settings");

    $("ownerPhone").value = settings.owner_phone || "";
    $("roblox").value = settings.roblox || "";
    $("tiktok").value = settings.tiktok || "";
    $("snapchat").value = settings.snapchat || "";
    $("acceptMessage").value = settings.message || "";
  } catch (error) {
    message("settingsMessage", error.message);
  }
}

// حفظ معلومات الحساب
$("settingsForm").addEventListener("submit", async event => {
  event.preventDefault();

  const data = {
    owner_phone: $("ownerPhone").value,
    roblox: $("roblox").value,
    tiktok: $("tiktok").value,
    snapchat: $("snapchat").value,
    message: $("acceptMessage").value
  };

  try {
    await api("/api/admin/settings", {
      method: "PUT",
      body: JSON.stringify(data)
    });

    message("settingsMessage", "تم حفظ المعلومات بنجاح", true);
  } catch (error) {
    message("settingsMessage", error.message);
  }
});

// التنقل بين الأقسام
document.querySelectorAll(".tab").forEach(tab => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach(item =>
      item.classList.remove("active")
    );

    document.querySelectorAll(".dashboard-section").forEach(section =>
      section.classList.add("hidden")
    );

    tab.classList.add("active");
    $(tab.dataset.tab).classList.remove("hidden");
  });
});

$("refreshRequests").addEventListener("click", loadRequests);

// تسجيل الخروج
$("logoutButton").addEventListener("click", async () => {
  try {
    await api("/api/admin/logout", { method: "POST" });
    showPage("visitorPage");
  } catch (error) {
    alert(error.message);
  }
});

// استعادة جلسة الإدارة
(async function init() {
  try {
    const result = await api("/api/admin/me");

    if (result.loggedIn) {
      await openDashboard();
    }
  } catch {
    showPage("visitorPage");
  }
})();

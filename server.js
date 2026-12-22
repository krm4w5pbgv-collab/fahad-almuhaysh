
const express = require("express");
const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const helmet = require("helmet");

const app = express();
const PORT = process.env.PORT || 10000;

const DATA_DIR = process.env.DATA_DIR || "./data";
fs.mkdirSync(DATA_DIR, { recursive: true });

// إعداد الثقة بالـ Proxy في Render
app.set("trust proxy", 1);

const db = new Database(path.join(DATA_DIR, "fahad.sqlite"));
db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  status TEXT DEFAULT 'pending',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

const defaults = {
  owner_phone: "",
  roblox: "",
  tiktok: "",
  snapchat: "",
  message: "تم قبول طلبك! هذه معلومات التواصل الخاصة بفهد المحيش."
};

for (const [key, value] of Object.entries(defaults)) {
  db.prepare(
    "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)"
  ).run(key, value);
}

app.use(helmet({
  contentSecurityPolicy: false
}));

app.use(express.json({ limit: "20kb" }));
app.use(express.urlencoded({ extended: false }));

// إعداد جلسات الإدارة
app.use(session({
  store: new SQLiteStore({
    db: "sessions.sqlite",
    dir: DATA_DIR,
    concurrentDB: true
  }),
  name: "fahad_admin",
  secret: process.env.SESSION_SECRET || "CHANGE_THIS_SECRET_BEFORE_DEPLOYING",
  resave: false,
  saveUninitialized: false,
  proxy: true,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 1000 * 60 * 60 * 8
  }
}));

app.use(express.static(path.join(__dirname, "public")));

function adminOnly(req, res, next) {
  if (!req.session.isAdmin) {
    return res.status(401).json({ error: "غير مصرح لك" });
  }
  next();
}

function getSettings() {
  return Object.fromEntries(
    db.prepare("SELECT key, value FROM settings").all()
      .map(item => [item.key, item.value])
  );
}

function clean(value, max = 200) {
  return String(value || "").trim().slice(0, max);
}

// حالة الموقع
app.get("/api/status", (req, res) => {
  res.json({ ok: true, site: "فهد المحيش" });
});

// تقديم طلب جديد
app.post("/api/requests", (req, res) => {
  const name = clean(req.body.name, 100);
  const phone = clean(req.body.phone, 25);

  if (name.length < 2 || phone.length < 8) {
    return res.status(400).json({
      error: "يرجى إدخال الاسم ورقم الجوال بشكل صحيح"
    });
  }

  const result = db.prepare(
    "INSERT INTO requests (name, phone) VALUES (?, ?)"
  ).run(name, phone);

  res.json({
    success: true,
    message: "تم إرسال طلبك بنجاح",
    id: result.lastInsertRowid
  });
});

// تسجيل دخول الإدارة
app.post("/api/admin/login", (req, res) => {
  const username = clean(req.body.username, 100);
  const password = String(req.body.password || "");

  const correctUsername = process.env.ADMIN_USERNAME;
  const correctPassword = process.env.ADMIN_PASSWORD;

  if (!correctUsername || !correctPassword) {
    return res.status(503).json({
      error: "إعدادات الإدارة غير مكتملة"
    });
  }

  if (
    username !== correctUsername ||
    password !== correctPassword
  ) {
    return res.status(401).json({
      error: "اسم المستخدم أو كلمة المرور غير صحيحة"
    });
  }

  req.session.regenerate(err => {
    if (err) {
      return res.status(500).json({
        error: "تعذر تسجيل الدخول"
      });
    }

    req.session.isAdmin = true;

    req.session.save(err => {
      if (err) {
        return res.status(500).json({
          error: "تعذر حفظ جلسة الدخول"
        });
      }

      res.json({ success: true });
    });
  });
});

// تسجيل الخروج
app.post("/api/admin/logout", adminOnly, (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("fahad_admin");
    res.json({ success: true });
  });
});

// التحقق من جلسة الإدارة
app.get("/api/admin/me", (req, res) => {
  res.json({ loggedIn: !!req.session.isAdmin });
});

// عرض الطلبات والأرقام
app.get("/api/admin/requests", adminOnly, (req, res) => {
  const requests = db.prepare(
    "SELECT * FROM requests ORDER BY id DESC"
  ).all();

  res.json(requests);
});

// عرض إعدادات الإدارة
app.get("/api/admin/settings", adminOnly, (req, res) => {
  res.json(getSettings());
});

// تعديل إعدادات الإدارة
app.put("/api/admin/settings", adminOnly, (req, res) => {
  const allowed = [
    "owner_phone",
    "roblox",
    "tiktok",
    "snapchat",
    "message"
  ];

  const update = db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) " +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  );

  const save = db.transaction(() => {
    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        update.run(key, clean(req.body[key], 500));
      }
    }
  });

  save();

  res.json({
    success: true,
    settings: getSettings()
  });
});

// قبول أو رفض الطلب
app.post("/api/admin/requests/:id/status", adminOnly, async (req, res) => {
  const id = Number(req.params.id);
  const status = req.body.status;

  if (
    !Number.isInteger(id) ||
    id < 1 ||
    !["accepted", "rejected"].includes(status)
  ) {
    return res.status(400).json({
      error: "بيانات غير صحيحة"
    });
  }

  const request = db.prepare(
    "SELECT * FROM requests WHERE id = ?"
  ).get(id);

  if (!request) {
    return res.status(404).json({
      error: "الطلب غير موجود"
    });
  }

  if (request.status !== "pending") {
    return res.status(409).json({
      error: "تمت معالجة هذا الطلب مسبقاً"
    });
  }

  db.prepare(
    "UPDATE requests SET status = ? WHERE id = ?"
  ).run(status, id);

  let whatsapp = "not_configured";

  if (status === "accepted") {
    const settings = getSettings();

    if (
      process.env.WHATSAPP_TOKEN &&
      process.env.WHATSAPP_PHONE_NUMBER_ID &&
      process.env.WHATSAPP_TEMPLATE_NAME
    ) {
      try {
        const phone = request.phone.replace(/[^\d]/g, "");

        const response = await fetch(
          `https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION || "v23.0"}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              messaging_product: "whatsapp",
              to: phone,
              type: "template",
              template: {
                name: process.env.WHATSAPP_TEMPLATE_NAME,
                language: {
                  code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || "ar"
                },
                components: [{
                  type: "body",
                  parameters: [
                    { type: "text", text: request.name },
                    { type: "text", text: settings.owner_phone || "غير محدد" },
                    { type: "text", text: settings.roblox || "غير محدد" },
                    { type: "text", text: settings.tiktok || "غير محدد" },
                    { type: "text", text: settings.snapchat || "غير محدد" }
                  ]
                }]
              }
            })
          }
        );

        whatsapp = response.ok ? "sent" : "failed";
      } catch (error) {
        whatsapp = "failed";
      }
    }
  }

  res.json({
    success: true,
    status,
    whatsapp
  });
});

// حذف طلب
app.delete("/api/admin/requests/:id", adminOnly, (req, res) => {
  const result = db.prepare(
    "DELETE FROM requests WHERE id = ?"
  ).run(Number(req.params.id));

  res.json({
    success: result.changes > 0
  });
});

// الصفحة الرئيسية
app.get("*path", (req, res) => {
  res.sendFile(
    path.join(__dirname, "public", "index.html")
  );
});

// تشغيل السيرفر
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Fahad Almuhaysh running on port ${PORT}`);
});

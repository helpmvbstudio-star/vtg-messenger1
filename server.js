import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import nodemailer from 'nodemailer';
import admin from 'firebase-admin';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.json({ limit: '50mb' })); // Увеличиваем лимит для фото

// Инициализация Firebase (с фолбеком)
let db = null;
try {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount)
    });
    db = admin.firestore();
    console.log('Firebase Admin успешно инициализирован.');
  } else {
    console.warn('ВНИМАНИЕ: Ключи Firebase не найдены. Работаем с in-memory fallback.');
  }
} catch (error) {
  console.error('Ошибка инициализации Firebase:', error.message);
}

// In-memory fallback if no Firebase
const fallbackDB = {
  users: {},
  chats: {},
  messages: {}
};

// Инициализация Nodemailer (с фолбеком)
let transporter = null;
try {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: process.env.SMTP_PORT || 465,
    secure: true,
    auth: {
      user: process.env.SMTP_USER || 'helpmvbstudio@gmail.com',
      pass: process.env.SMTP_PASS || 'ceex wqxc uvrw nbsp',
    },
  });
} catch (error) {
  console.error('Ошибка инициализации Nodemailer:', error);
}

app.post('/api/send-code', (req, res) => {
  const { email } = req.body;
  const code = Math.floor(100000 + Math.random() * 900000).toString();
  
  if (transporter) {
    transporter.sendMail({
      from: '"ВТГ Мессенджер" <no-reply@vtg.com>',
      to: email,
      subject: 'Код авторизации ВТГ',
      text: `Ваш код авторизации: ${code}`
    }).then(() => {
      res.json({ success: true, code });
    }).catch(err => {
      console.log(`[ФОЛБЕК] Не удалось отправить письмо. Код для ${email}: ${code}`);
      res.json({ success: true, code });
    });
  } else {
    console.log(`[SMTP НЕ НАСТРОЕН] Код авторизации для ${email}: ${code}`);
    res.json({ success: true, code });
  }
});

app.post('/api/users', async (req, res) => {
  try {
    const { email, firstName, lastName, username, avatar } = req.body;
    const userData = {
      email, firstName, lastName, username, avatar,
      bio: '', premium: false, scamCount: 0, showBadge: true, createdAt: new Date().toISOString()
    };
    if (db) {
      await db.collection('users').doc(email).set(userData);
    } else {
      fallbackDB.users[email] = userData;
    }
    res.json({ success: true, user: userData });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/users/:email', async (req, res) => {
  try {
    const email = req.params.email;
    if (db) {
      const doc = await db.collection('users').doc(email).get();
      if (doc.exists) res.json({ success: true, user: doc.data() });
      else res.json({ success: false });
    } else {
      const user = fallbackDB.users[email];
      if (user) res.json({ success: true, user });
      else res.json({ success: false });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/users/find/:username', async (req, res) => {
  try {
    let username = req.params.username;
    if (username.startsWith('@')) username = username.substring(1);
    
    if (db) {
      const snapshot = await db.collection('users').where('username', '==', username).get();
      if (!snapshot.empty) {
        res.json({ success: true, user: snapshot.docs[0].data() });
      } else res.json({ success: false });
    } else {
      const user = Object.values(fallbackDB.users).find(u => u.username === username);
      if (user) res.json({ success: true, user });
      else res.json({ success: false });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/users/:email', async (req, res) => {
  try {
    const email = req.params.email;
    const updates = req.body;
    if (db) {
      await db.collection('users').doc(email).update(updates);
    } else {
      fallbackDB.users[email] = { ...fallbackDB.users[email], ...updates };
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/chats', async (req, res) => {
  try {
    const { id, name, photo, type, participants } = req.body;
    const chatData = { id, name, photo, type, participants, createdAt: new Date().toISOString() };
    if (db) {
      await db.collection('chats').doc(id).set(chatData);
    } else {
      fallbackDB.chats[id] = chatData;
    }
    res.json({ success: true, chat: chatData });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/chats/:email', async (req, res) => {
  try {
    const email = req.params.email;
    let chats = [];
    if (db) {
      const snapshot = await db.collection('chats').where('participants', 'array-contains', email).get();
      snapshot.forEach(doc => chats.push(doc.data()));
    } else {
      chats = Object.values(fallbackDB.chats).filter(c => c.participants && c.participants.includes(email));
    }
    res.json({ success: true, chats });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/messages/:chatId', async (req, res) => {
  try {
    const chatId = req.params.chatId;
    let msgs = [];
    if (db) {
      const snapshot = await db.collection('chats').doc(chatId).collection('messages').orderBy('timestamp').get();
      snapshot.forEach(doc => msgs.push(doc.data()));
    } else {
      msgs = fallbackDB.messages[chatId] || [];
    }
    res.json({ success: true, messages: msgs });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Админ роуты
app.post('/api/admin/action', async (req, res) => {
  try {
    const { code, action, email } = req.body;
    if (code !== 'IGROPIKSEL') return res.json({ success: false, error: 'Invalid code' });
    
    if (action === 'premium') {
      if (db) {
        await db.collection('users').doc(email).update({ premium: true });
      } else {
        if (fallbackDB.users[email]) fallbackDB.users[email].premium = true;
      }
      io.emit('userPremiumUpdate', { email, premium: true });
    } else if (action === 'delete') {
      if (db) {
        await db.collection('users').doc(email).delete();
      } else {
        delete fallbackDB.users[email];
      }
      io.emit('userDeleted', email);
    }
    res.json({ success: true });
  } catch(error) {
    res.status(500).json({ error: error.message });
  }
});

// Socket.io Логика
io.on('connection', (socket) => {
  console.log('Пользователь подключился:', socket.id);
  
  socket.on('joinChat', (chatId) => {
    socket.join(chatId);
  });

  socket.on('sendMessage', async (data) => {
    if (db) {
      try {
        await db.collection('chats').doc(data.chatId).collection('messages').add(data);
      } catch (err) {
        console.error('Ошибка сохранения сообщения:', err);
      }
    } else {
      if (!fallbackDB.messages[data.chatId]) fallbackDB.messages[data.chatId] = [];
      fallbackDB.messages[data.chatId].push(data);
    }
    io.to(data.chatId).emit('newMessage', data);
    socket.broadcast.emit('chatUpdate', data);
  });
  
  socket.on('reportUser', async (reportedEmail) => {
    try {
      let newCount = 0;
      if (db) {
        const userRef = db.collection('users').doc(reportedEmail);
        const doc = await userRef.get();
        if (doc.exists) {
          newCount = (doc.data().scamCount || 0) + 1;
          if (newCount >= 5) {
            await userRef.delete();
          } else if (newCount >= 3) {
            await userRef.update({ scamCount: newCount, bio: '' });
          } else {
            await userRef.update({ scamCount: newCount });
          }
        }
      } else {
        if (fallbackDB.users[reportedEmail]) {
          newCount = (fallbackDB.users[reportedEmail].scamCount || 0) + 1;
          if (newCount >= 5) delete fallbackDB.users[reportedEmail];
          else {
            fallbackDB.users[reportedEmail].scamCount = newCount;
            if (newCount >= 3) fallbackDB.users[reportedEmail].bio = '';
          }
        }
      }

      if (newCount >= 5) {
        io.emit('userDeleted', reportedEmail);
      } else if (newCount >= 3) {
        io.emit('userScamStatus', { email: reportedEmail, isScam: true });
      }
    } catch(err) {
      console.error('Ошибка репорта:', err);
    }
  });

  socket.on('disconnect', () => {});
});

// Раздача статики
app.use(express.static(path.join(__dirname)));

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Сервер ВТГ запущен на порту ${PORT}`);
});

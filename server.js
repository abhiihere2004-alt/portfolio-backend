require('dotenv').config();

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');

const Message = require('./models/Message');
const Order = require('./models/Order');
const { requireAdmin } = require('./middleware/auth');

const app = express();
const PORT = process.env.PORT || 5000;

// Render sits behind a proxy — needed so rate limiting sees the real visitor IP.
app.set('trust proxy', 1);
app.use(express.json({ limit: '50kb' }));

// ---------- CORS ----------
// CLIENT_ORIGIN may be one origin or a comma-separated list, e.g.
// CLIENT_ORIGIN=https://abdullah-saeed-portfolio.netlify.app,http://localhost:5173
const allowedOrigins = (process.env.CLIENT_ORIGIN || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      // No Origin header (curl, same-origin admin page) -> allow.
      if (!origin) return callback(null, true);
      // If CLIENT_ORIGIN is not set yet, allow all (set it in production).
      if (allowedOrigins.length === 0) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error('Not allowed by CORS'));
    },
  })
);

// ---------- Database (graceful: server still starts if Mongo is down) ----------
let dbState = 'not configured';

async function connectDB() {
  if (!process.env.MONGODB_URI) {
    dbState = 'not configured';
    console.warn('MONGODB_URI is not set — messages cannot be saved yet.');
    return;
  }
  try {
    await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 10000,
    });
    dbState = 'connected';
    console.log('MongoDB connected.');
  } catch (err) {
    dbState = 'connection failed';
    console.error('MongoDB connection failed:', err.message);
    // Retry in the background; health endpoint keeps reporting the state.
    setTimeout(connectDB, 30000).unref();
  }
}

mongoose.connection.on('disconnected', () => {
  if (dbState === 'connected') dbState = 'disconnected';
});
mongoose.connection.on('connected', () => {
  dbState = 'connected';
});

function requireDB(req, res, next) {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      ok: false,
      error: 'Database is not connected right now. Please try again in a minute.',
    });
  }
  return next();
}

// ---------- Rate limits ----------
const messageLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many messages. Please wait a few minutes and try again.' },
});

const orderLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many order requests. Please wait a few minutes and try again.' },
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many login attempts. Please wait a few minutes.' },
});

// ---------- Health ----------
app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'portfolio-backend', db: dbState });
});

// ---------- Public: submit a contact message ----------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

app.post('/api/messages', messageLimiter, async (req, res) => {
  const { name, email, subject, message, website } = req.body || {};

  // Honeypot: real visitors never fill the hidden "website" field.
  // Pretend success so bots learn nothing, but save nothing.
  if (website) {
    return res.status(201).json({ ok: true, message: 'Message sent. Thank you!' });
  }

  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanEmail = typeof email === 'string' ? email.trim() : '';
  const cleanSubject = typeof subject === 'string' ? subject.trim() : '';
  const cleanMessage = typeof message === 'string' ? message.trim() : '';

  if (!cleanName || cleanName.length > 100) {
    return res.status(400).json({ ok: false, error: 'Please enter your name (max 100 characters).' });
  }
  if (!EMAIL_RE.test(cleanEmail) || cleanEmail.length > 200) {
    return res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
  }
  if (cleanSubject.length > 200) {
    return res.status(400).json({ ok: false, error: 'Subject is too long (max 200 characters).' });
  }
  if (!cleanMessage || cleanMessage.length > 5000) {
    return res.status(400).json({ ok: false, error: 'Please write a message (max 5000 characters).' });
  }

  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      ok: false,
      error: 'Messages are temporarily unavailable. Please try again in a minute.',
    });
  }

  try {
    await Message.create({
      name: cleanName,
      email: cleanEmail,
      subject: cleanSubject,
      message: cleanMessage,
    });
    return res.status(201).json({ ok: true, message: 'Message sent. Thank you!' });
  } catch (err) {
    console.error('Saving message failed:', err.message);
    return res.status(500).json({ ok: false, error: 'Could not send your message. Please try again.' });
  }
});

// ---------- Public: submit an order request ----------
// No online payment: this saves the order request only. Abdullah confirms
// scope/price with the client afterwards (50% advance agreed separately).
app.post('/api/orders', orderLimiter, async (req, res) => {
  const { name, email, phone, service, details, budget, deadline, website } = req.body || {};

  // Honeypot: hidden "website" field — bots fill it, humans never see it.
  if (website) {
    return res.status(201).json({ ok: true, message: 'Order request received. Thank you!' });
  }

  const clean = (v) => (typeof v === 'string' ? v.trim() : '');
  const cleanName = clean(name);
  const cleanEmail = clean(email);
  const cleanPhone = clean(phone);
  const cleanService = clean(service);
  const cleanDetails = clean(details);
  const cleanBudget = clean(budget);
  const cleanDeadline = clean(deadline);

  if (!cleanName || cleanName.length > 100) {
    return res.status(400).json({ ok: false, error: 'Please enter your name (max 100 characters).' });
  }
  if (!EMAIL_RE.test(cleanEmail) || cleanEmail.length > 200) {
    return res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
  }
  if (cleanPhone.length > 30) {
    return res.status(400).json({ ok: false, error: 'Phone/WhatsApp number is too long.' });
  }
  if (!Order.SERVICES.includes(cleanService)) {
    return res.status(400).json({
      ok: false,
      error: `Please choose a service: ${Order.SERVICES.join(', ')}.`,
    });
  }
  if (!cleanDetails || cleanDetails.length > 5000) {
    return res.status(400).json({ ok: false, error: 'Please describe your project (max 5000 characters).' });
  }
  if (cleanBudget.length > 100 || cleanDeadline.length > 100) {
    return res.status(400).json({ ok: false, error: 'Budget/deadline text is too long.' });
  }

  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      ok: false,
      error: 'Orders are temporarily unavailable. Please try again in a minute.',
    });
  }

  try {
    const order = await Order.create({
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      service: cleanService,
      details: cleanDetails,
      budget: cleanBudget,
      deadline: cleanDeadline,
    });
    return res.status(201).json({
      ok: true,
      message: 'Order request received. Abdullah will contact you soon.',
      orderId: order._id,
    });
  } catch (err) {
    console.error('Saving order failed:', err.message);
    return res.status(500).json({ ok: false, error: 'Could not send your order. Please try again.' });
  }
});

// ---------- Admin login (password only, no registration) ----------
function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

app.post('/api/admin/login', loginLimiter, (req, res) => {
  const { password } = req.body || {};

  if (!process.env.ADMIN_PASSWORD || !process.env.JWT_SECRET) {
    return res.status(500).json({ ok: false, error: 'Server is not configured for admin login.' });
  }
  if (!password || !safeEqual(password, process.env.ADMIN_PASSWORD)) {
    return res.status(401).json({ ok: false, error: 'Wrong password.' });
  }

  const token = jwt.sign({ role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '12h' });
  return res.json({ ok: true, token });
});

// ---------- Admin: read / manage messages ----------
app.get('/api/messages', requireAdmin, requireDB, async (req, res) => {
  try {
    const messages = await Message.find().sort({ createdAt: -1 }).limit(200).lean();
    const unread = messages.filter((m) => !m.read).length;
    return res.json({ ok: true, count: messages.length, unread, messages });
  } catch (err) {
    console.error('Listing messages failed:', err.message);
    return res.status(500).json({ ok: false, error: 'Could not load messages.' });
  }
});

app.patch('/api/messages/:id/read', requireAdmin, requireDB, async (req, res) => {
  // Default: mark read. Send { "read": false } to mark unread again.
  const read = req.body && req.body.read === false ? false : true;
  try {
    const updated = await Message.findByIdAndUpdate(
      req.params.id,
      { read },
      { new: true }
    ).lean();
    if (!updated) {
      return res.status(404).json({ ok: false, error: 'Message not found.' });
    }
    return res.json({ ok: true, message: updated });
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(400).json({ ok: false, error: 'Invalid message id.' });
    }
    console.error('Updating message failed:', err.message);
    return res.status(500).json({ ok: false, error: 'Could not update the message.' });
  }
});

app.delete('/api/messages/:id', requireAdmin, requireDB, async (req, res) => {
  try {
    const deleted = await Message.findByIdAndDelete(req.params.id).lean();
    if (!deleted) {
      return res.status(404).json({ ok: false, error: 'Message not found.' });
    }
    return res.json({ ok: true, message: 'Message deleted.' });
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(400).json({ ok: false, error: 'Invalid message id.' });
    }
    console.error('Deleting message failed:', err.message);
    return res.status(500).json({ ok: false, error: 'Could not delete the message.' });
  }
});

// ---------- Admin: read / manage orders ----------
app.get('/api/orders', requireAdmin, requireDB, async (req, res) => {
  try {
    const orders = await Order.find().sort({ createdAt: -1 }).limit(200).lean();
    const newCount = orders.filter((o) => o.status === 'new').length;
    return res.json({ ok: true, count: orders.length, new: newCount, orders });
  } catch (err) {
    console.error('Listing orders failed:', err.message);
    return res.status(500).json({ ok: false, error: 'Could not load orders.' });
  }
});

app.patch('/api/orders/:id/status', requireAdmin, requireDB, async (req, res) => {
  const status = req.body && typeof req.body.status === 'string' ? req.body.status.trim() : '';
  if (!Order.STATUSES.includes(status)) {
    return res.status(400).json({
      ok: false,
      error: `Status must be one of: ${Order.STATUSES.join(', ')}.`,
    });
  }
  try {
    const updated = await Order.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true }
    ).lean();
    if (!updated) {
      return res.status(404).json({ ok: false, error: 'Order not found.' });
    }
    return res.json({ ok: true, order: updated });
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(400).json({ ok: false, error: 'Invalid order id.' });
    }
    console.error('Updating order failed:', err.message);
    return res.status(500).json({ ok: false, error: 'Could not update the order.' });
  }
});

app.delete('/api/orders/:id', requireAdmin, requireDB, async (req, res) => {
  try {
    const deleted = await Order.findByIdAndDelete(req.params.id).lean();
    if (!deleted) {
      return res.status(404).json({ ok: false, error: 'Order not found.' });
    }
    return res.json({ ok: true, message: 'Order deleted.' });
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(400).json({ ok: false, error: 'Invalid order id.' });
    }
    console.error('Deleting order failed:', err.message);
    return res.status(500).json({ ok: false, error: 'Could not delete the order.' });
  }
});

// ---------- Admin page + root ----------
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.get('/', (req, res) => {
  res.json({ ok: true, service: 'portfolio-backend', health: '/api/health', admin: '/admin' });
});

app.use('/api', (req, res) => {
  res.status(404).json({ ok: false, error: 'Not found.' });
});

// CORS errors and bad JSON land here.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err && err.message === 'Not allowed by CORS') {
    return res.status(403).json({ ok: false, error: 'Origin not allowed.' });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ ok: false, error: 'Invalid JSON.' });
  }
  console.error(err);
  return res.status(500).json({ ok: false, error: 'Something went wrong.' });
});

connectDB();

app.listen(PORT, () => {
  console.log(`Portfolio backend listening on port ${PORT}`);
});

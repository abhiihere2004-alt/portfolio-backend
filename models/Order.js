const mongoose = require('mongoose');

const SERVICES = ['Website Development', 'E-Commerce Store', 'Web App', 'Other'];
const STATUSES = ['new', 'contacted', 'in-progress', 'completed', 'cancelled'];

const orderSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 200 },
    phone: { type: String, trim: true, maxlength: 30, default: '' },
    service: { type: String, required: true, enum: SERVICES },
    details: { type: String, required: true, trim: true, maxlength: 5000 },
    budget: { type: String, trim: true, maxlength: 100, default: '' },
    deadline: { type: String, trim: true, maxlength: 100, default: '' },
    status: { type: String, enum: STATUSES, default: 'new' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Order', orderSchema);
module.exports.SERVICES = SERVICES;
module.exports.STATUSES = STATUSES;

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const healthRoutes = require('./routes/health.routes');
const authRoutes = require('./routes/auth.routes');
const propertiesRoutes = require('./routes/properties.routes');
const adminRoutes = require('./routes/admin.routes');
const seekerRoutes = require('./routes/seeker.routes');
const ownerRoutes = require('./routes/owner.routes');
const developerRoutes = require('./routes/developer.routes');
const supportRoutes = require('./routes/support.routes');
const aiRoutes = require('./routes/ai.routes');

const app = express();
const PORT = process.env.PORT || 5000;
const RAW_CORS_ORIGINS = (process.env.CORS_ORIGIN || 'http://localhost:5500')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.set('trust proxy', 1);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || RAW_CORS_ORIGINS.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by CORS'));
    },
    credentials: true,
  })
);
app.use(express.json());

// API routes
app.use('/api', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/properties', propertiesRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/seeker', seekerRoutes);
app.use('/api/owner', ownerRoutes);
app.use('/api/developer', developerRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/ai', aiRoutes);

app.listen(PORT, () => {
  console.log(`B4Umove backend running on http://localhost:${PORT}`);
});

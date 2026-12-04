import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { isSupabaseConfigured } from './config/supabase.js';
import { isGeminiConfigured } from './config/gemini.js';
import authRoutes from './routes/auth.routes.js';
import documentRoutes from './routes/document.routes.js';
import planRoutes from './routes/plan.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import reminderRoutes from './routes/reminder.routes.js';
import chatRoutes from './routes/chat.routes.js';
import integrationRoutes from './routes/integration.routes.js';
import clinicianRoutes from './routes/clinician.routes.js';
import coordinatorRoutes from './routes/coordinator.routes.js';
import recoveryRoutes from './routes/recovery.routes.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

/**
 * Creates and configures the Express application instance.
 */
export function createApp() {
  const app = express();

  const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        const corsError = new Error('Origin not allowed by CORS');
        corsError.statusCode = 403;
        corsError.code = 'CORS_FORBIDDEN';
        return callback(corsError);
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'dischargebridge-api',
      supabaseConfigured: isSupabaseConfigured(),
      geminiConfigured: isGeminiConfigured(),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/documents', documentRoutes);
  app.use('/api/plans', planRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/reminders', reminderRoutes);
  app.use('/api/chat', chatRoutes);
  app.use('/api/integrations', integrationRoutes);
  app.use('/api/clinician', clinicianRoutes);
  app.use('/api/coordinator', coordinatorRoutes);
  app.use('/api/recovery', recoveryRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

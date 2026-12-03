import path from 'node:path';
import multer from 'multer';
import { detectFileSignature } from '../utils/validation.js';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png']);

const storage = multer.memoryStorage();

const uploader = multer({
  storage,
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
  fileFilter(_req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mimeOk = ALLOWED_MIME_TYPES.has(file.mimetype);
    const extOk = ALLOWED_EXTENSIONS.has(ext);

    if (!mimeOk || !extOk) {
      const err = new Error(
        'Unsupported file type. Only PDF, JPG, JPEG, and PNG files up to 10 MB are allowed.'
      );
      err.statusCode = 400;
      err.code = 'UNSUPPORTED_FILE_TYPE';
      return cb(err);
    }

    return cb(null, true);
  },
});

/**
 * Handles single-file multipart upload under field `file`, validates magic bytes,
 * and translates Multer limits into clean JSON errors.
 */
export function handleDocumentUpload(req, res, next) {
  uploader.single('file')(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({
            error: {
              code: 'FILE_TOO_LARGE',
              message: 'File exceeds the 10 MB size limit.',
            },
          });
        }
        return res.status(400).json({
          error: {
            code: 'UPLOAD_ERROR',
            message: err.message || 'Invalid multipart upload.',
          },
        });
      }

      return res.status(err.statusCode || 400).json({
        error: {
          code: err.code || 'INVALID_FILE',
          message: err.message || 'Invalid uploaded file.',
        },
      });
    }

    if (!req.file) {
      return res.status(400).json({
        error: {
          code: 'MISSING_FILE',
          message: 'Please attach a PDF, JPG, or PNG file under field "file".',
        },
      });
    }

    const detected = detectFileSignature(req.file.buffer);
    if (!detected) {
      return res.status(400).json({
        error: {
          code: 'INVALID_FILE_SIGNATURE',
          message:
            'File contents do not match a valid PDF, JPEG, or PNG document.',
        },
      });
    }

    req.validatedFile = {
      buffer: req.file.buffer,
      sizeBytes: req.file.size,
      originalName: req.file.originalname,
      mimeType: detected.mimeType,
      extension: detected.extension,
    };

    return next();
  });
}

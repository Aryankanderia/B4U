const multer = require('multer');
const { MAX_IMAGE_BYTES } = require('../utils/imageValidation');

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: 10,
  },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_MIMES.has(file.mimetype)) {
      const err = new Error('Only JPEG, PNG, and WebP images are allowed.');
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  },
});

/**
 * Express middleware wrapping Multer so file size/type errors return clean 400 JSON.
 */
function uploadPropertyImagesMiddleware(req, res, next) {
  upload.array('images', 10)(req, res, (err) => {
    if (!err) return next();

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Each image must be 5 MB or smaller.' });
      }
      if (err.code === 'LIMIT_FILE_COUNT') {
        return res.status(400).json({ error: 'You can upload up to 10 images at a time.' });
      }
      return res.status(400).json({ error: err.message });
    }

    return res.status(err.statusCode || 400).json({
      error: err.message || 'Invalid image upload.',
    });
  });
}

module.exports = { uploadPropertyImagesMiddleware };

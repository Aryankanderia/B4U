const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roleGuard');
const { uploadPropertyImagesMiddleware } = require('../middleware/upload');
const {
  listPublicProperties,
  getPublicPropertyById,
  listMyProperties,
  createProperty,
  updateProperty,
  archiveProperty,
  resubmitRejectedProperty,
} = require('../controllers/properties.controller');
const { getPropertyVisitSlots } = require('../controllers/seeker.controller');
const {
  uploadPropertyImages,
  setPrimaryPropertyImage,
  deletePropertyImage,
  streamPublicPropertyImage,
} = require('../controllers/propertyImages.controller');
const {
  listPropertyReviews,
  upsertPropertyReview,
  deletePropertyReview,
} = require('../controllers/propertyReviews.controller');

const router = express.Router();

// Owner-specific route must be defined BEFORE /:id
router.get('/mine', requireAuth, requireRole('owner'), listMyProperties);

// Public approved listings & secure public image proxy
router.get('/', listPublicProperties);
router.get('/:id/visit-slots', requireAuth, getPropertyVisitSlots);
router.get('/:id/images/:imageId/file', streamPublicPropertyImage);
router.get('/:id/reviews', listPropertyReviews);
router.post('/:id/reviews', requireAuth, requireRole('student'), upsertPropertyReview);
router.delete('/:id/reviews/:reviewId', requireAuth, requireRole('student'), deletePropertyReview);
router.get('/:id', getPublicPropertyById);

// Owner-only listing management (Admins cannot create, edit, or archive owner listings)
router.post('/', requireAuth, requireRole('owner'), createProperty);
router.patch('/:id', requireAuth, requireRole('owner'), updateProperty);
router.patch('/:id/archive', requireAuth, requireRole('owner'), archiveProperty);
router.post('/:id/resubmit', requireAuth, requireRole('owner'), resubmitRejectedProperty);

// Property image management (private Storage bucket: property-images, owner-only)
router.post(
  '/:id/images',
  requireAuth,
  requireRole('owner'),
  uploadPropertyImagesMiddleware,
  uploadPropertyImages
);
router.patch(
  '/:id/images/:imageId/primary',
  requireAuth,
  requireRole('owner'),
  setPrimaryPropertyImage
);
router.delete(
  '/:id/images/:imageId',
  requireAuth,
  requireRole('owner'),
  deletePropertyImage
);

module.exports = router;

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roleGuard');
const {
  getSeekerOverview,
  listSeekerFavorites,
  addSeekerFavorite,
  removeSeekerFavorite,
  listSeekerEnquiries,
  createSeekerEnquiry,
  getMovefitData,
  upsertMovefitProfile,
} = require('../controllers/seeker.controller');

const router = express.Router();

router.use(requireAuth, requireRole('student'));

router.get('/overview', getSeekerOverview);
router.get('/favorites', listSeekerFavorites);
router.post('/favorites/:propertyId', addSeekerFavorite);
router.delete('/favorites/:propertyId', removeSeekerFavorite);
router.get('/enquiries', listSeekerEnquiries);
router.post('/enquiries', createSeekerEnquiry);
router.get('/movefit', getMovefitData);
router.put('/movefit', upsertMovefitProfile);

module.exports = router;

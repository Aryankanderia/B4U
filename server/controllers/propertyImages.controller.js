const { supabase, isSupabaseConfigured } = require('../config/supabase');
const { isValidUuid } = require('../validators/property.validator');
const { detectImageType, buildStoragePath } = require('../utils/imageValidation');
const { BUCKET, SIGNED_URL_EXPIRES_IN } = require('../utils/signedUrls');

/**
 * Verifies property existence and caller ownership (owner only).
 */
async function verifyPropertyOwnership(req, propertyId) {
  const { data: prop, error } = await req.supabase
    .from('properties')
    .select('id, owner_id')
    .eq('id', propertyId)
    .maybeSingle();

  if (error) {
    return { status: 500, error: 'Failed to verify property ownership.' };
  }
  if (!prop) {
    return { status: 404, error: 'Property not found.' };
  }
  if (prop.owner_id !== req.user.id) {
    return { status: 403, error: 'You do not have permission to manage images for this property.' };
  }
  return { property: prop };
}

/**
 * POST /api/properties/:id/images
 * Uploads 1–10 validated JPEG/PNG/WebP images to private Storage and records storage_path in DB.
 * Cleans up Storage objects automatically if DB insertion fails.
 */
async function uploadPropertyImages(req, res) {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid property ID format.' });
  }

  const files = Array.isArray(req.files) ? req.files : [];
  if (files.length === 0) {
    return res.status(400).json({ error: 'Please select at least one image file to upload.' });
  }

  // Validate actual file magic bytes for every file BEFORE uploading anything
  const validatedFiles = [];
  for (const file of files) {
    const detected = detectImageType(file.buffer);
    if (!detected) {
      return res.status(400).json({
        error: `Invalid image content for "${file.originalname}". Only real JPEG, PNG, and WebP files are accepted.`,
      });
    }
    validatedFiles.push({
      file,
      mime: detected.mime,
      ext: detected.ext,
      storagePath: buildStoragePath(id, detected.ext),
    });
  }

  const ownership = await verifyPropertyOwnership(req, id);
  if (ownership.error) {
    return res.status(ownership.status).json({ error: ownership.error });
  }

  // Check existing images for primary status & next display_order
  const { data: existingImages, error: existingErr } = await req.supabase
    .from('property_images')
    .select('id, is_primary, display_order')
    .eq('property_id', id)
    .order('display_order', { ascending: false });

  if (existingErr) {
    return res.status(500).json({ error: 'Failed to inspect existing property images.' });
  }

  const hasPrimary = (existingImages || []).some((img) => img.is_primary);
  let nextOrder =
    existingImages && existingImages.length > 0 ? (existingImages[0].display_order || 0) + 1 : 0;

  const uploadedPaths = [];
  const rowsToInsert = [];

  try {
    for (let i = 0; i < validatedFiles.length; i++) {
      const item = validatedFiles[i];
      const { error: uploadError } = await req.supabase.storage
        .from(BUCKET)
        .upload(item.storagePath, item.file.buffer, {
          contentType: item.mime,
          upsert: false,
        });

      if (uploadError) {
        if (uploadedPaths.length > 0) {
          await req.supabase.storage.from(BUCKET).remove(uploadedPaths).catch(() => {});
        }
        return res.status(400).json({
          error: uploadError.message || 'Failed to upload image to storage.',
        });
      }

      uploadedPaths.push(item.storagePath);
      rowsToInsert.push({
        property_id: id,
        storage_path: item.storagePath,
        image_url: null,
        is_primary: !hasPrimary && i === 0,
        display_order: nextOrder++,
      });
    }

    const { data: insertedRows, error: insertError } = await req.supabase
      .from('property_images')
      .insert(rowsToInsert)
      .select('id, property_id, storage_path, image_url, is_primary, display_order, created_at');

    if (insertError) {
      // Clean up Storage objects if DB insertion fails
      if (uploadedPaths.length > 0) {
        await req.supabase.storage.from(BUCKET).remove(uploadedPaths).catch(() => {});
      }
      return res.status(400).json({
        error: insertError.message || 'Failed to save image records.',
      });
    }

    // Generate temporary signed URLs for immediate response display
    const { data: signedData } = await req.supabase.storage
      .from(BUCKET)
      .createSignedUrls(uploadedPaths, SIGNED_URL_EXPIRES_IN);

    const signedMap = new Map(
      (signedData || []).filter((s) => s.path && s.signedUrl).map((s) => [s.path, s.signedUrl])
    );

    const images = (insertedRows || []).map((row) => ({
      ...row,
      signed_url: signedMap.get(row.storage_path) || null,
    }));

    return res.status(201).json({
      message: `${images.length} image(s) uploaded successfully.`,
      images,
    });
  } catch {
    if (uploadedPaths.length > 0) {
      await req.supabase.storage.from(BUCKET).remove(uploadedPaths).catch(() => {});
    }
    return res.status(500).json({ error: 'Unable to complete image upload.' });
  }
}

/**
 * PATCH /api/properties/:id/images/:imageId/primary
 * Sets the specified image as the single primary image for the property.
 */
async function setPrimaryPropertyImage(req, res) {
  const { id, imageId } = req.params;
  if (!isValidUuid(id) || !isValidUuid(imageId)) {
    return res.status(400).json({ error: 'Invalid property or image ID format.' });
  }

  const ownership = await verifyPropertyOwnership(req, id);
  if (ownership.error) {
    return res.status(ownership.status).json({ error: ownership.error });
  }

  try {
    const { data: targetImage, error: targetErr } = await req.supabase
      .from('property_images')
      .select('id, property_id, is_primary')
      .eq('id', imageId)
      .eq('property_id', id)
      .maybeSingle();

    if (targetErr) {
      return res.status(500).json({ error: 'Failed to load image record.' });
    }
    if (!targetImage) {
      return res.status(404).json({ error: 'Image not found for this property.' });
    }

    if (targetImage.is_primary) {
      return res.status(200).json({
        message: 'Image is already the primary image.',
        image: targetImage,
      });
    }

    const { data: prevPrimary } = await req.supabase
      .from('property_images')
      .select('id')
      .eq('property_id', id)
      .eq('is_primary', true)
      .maybeSingle();

    if (prevPrimary) {
      const { error: clearErr } = await req.supabase
        .from('property_images')
        .update({ is_primary: false })
        .eq('id', prevPrimary.id);

      if (clearErr) {
        return res.status(400).json({ error: clearErr.message || 'Failed to switch primary image.' });
      }
    }

    const { data: updated, error: setErr } = await req.supabase
      .from('property_images')
      .update({ is_primary: true })
      .eq('id', imageId)
      .eq('property_id', id)
      .select('id, property_id, storage_path, image_url, is_primary, display_order')
      .single();

    if (setErr) {
      if (prevPrimary) {
        await req.supabase
          .from('property_images')
          .update({ is_primary: true })
          .eq('id', prevPrimary.id)
          .catch(() => {});
      }
      return res.status(400).json({ error: setErr.message || 'Failed to set primary image.' });
    }

    return res.status(200).json({
      message: 'Primary image updated successfully.',
      image: updated,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to update primary image.' });
  }
}

/**
 * DELETE /api/properties/:id/images/:imageId
 * Deletes an image record and removes its private Storage object if present.
 */
async function deletePropertyImage(req, res) {
  const { id, imageId } = req.params;
  if (!isValidUuid(id) || !isValidUuid(imageId)) {
    return res.status(400).json({ error: 'Invalid property or image ID format.' });
  }

  const ownership = await verifyPropertyOwnership(req, id);
  if (ownership.error) {
    return res.status(ownership.status).json({ error: ownership.error });
  }

  try {
    const { data: targetImage, error: findErr } = await req.supabase
      .from('property_images')
      .select('id, property_id, storage_path, is_primary')
      .eq('id', imageId)
      .eq('property_id', id)
      .maybeSingle();

    if (findErr) {
      return res.status(500).json({ error: 'Failed to locate image record.' });
    }
    if (!targetImage) {
      return res.status(404).json({ error: 'Image not found for this property.' });
    }

    const { error: delErr } = await req.supabase
      .from('property_images')
      .delete()
      .eq('id', imageId)
      .eq('property_id', id);

    if (delErr) {
      return res.status(400).json({ error: delErr.message || 'Failed to delete image record.' });
    }

    if (targetImage.storage_path) {
      await req.supabase.storage.from(BUCKET).remove([targetImage.storage_path]).catch(() => {});
    }

    // If the deleted image was primary, promote the next remaining image
    if (targetImage.is_primary) {
      const { data: nextImg } = await req.supabase
        .from('property_images')
        .select('id')
        .eq('property_id', id)
        .order('display_order', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (nextImg) {
        await req.supabase
          .from('property_images')
          .update({ is_primary: true })
          .eq('id', nextImg.id);
      }
    }

    return res.status(200).json({
      message: 'Image deleted successfully.',
    });
  } catch {
    return res.status(500).json({ error: 'Unable to delete image.' });
  }
}

/**
 * GET /api/properties/:id/images/:imageId/file
 * Public backend media proxy for approved, available, non-archived properties.
 * Retrieves bytes from the private `property-images` bucket without exposing Storage keys or making the bucket public.
 */
async function streamPublicPropertyImage(req, res) {
  if (!isSupabaseConfigured || !supabase) {
    return res.status(503).json({ error: 'Storage service is not configured.' });
  }

  const { id, imageId } = req.params;
  if (!isValidUuid(id) || !isValidUuid(imageId)) {
    return res.status(400).json({ error: 'Invalid property or image ID format.' });
  }

  try {
    const { data: prop, error: propErr } = await supabase
      .from('properties')
      .select('id, approval_status, is_available, is_archived')
      .eq('id', id)
      .eq('approval_status', 'approved')
      .eq('is_available', true)
      .eq('is_archived', false)
      .maybeSingle();

    if (propErr) {
      return res.status(500).json({ error: 'Failed to verify property visibility.' });
    }
    if (!prop) {
      return res.status(404).json({ error: 'Property image not found or unavailable.' });
    }

    const { data: image, error: imgErr } = await supabase
      .from('property_images')
      .select('id, property_id, storage_path')
      .eq('id', imageId)
      .eq('property_id', id)
      .maybeSingle();

    if (imgErr) {
      return res.status(500).json({ error: 'Failed to locate property image.' });
    }
    if (!image || !image.storage_path) {
      return res.status(404).json({ error: 'Image not found for this property.' });
    }

    const { data: blob, error: downloadErr } = await supabase.storage
      .from(BUCKET)
      .download(image.storage_path);

    if (downloadErr || !blob) {
      return res.status(404).json({ error: 'Image file unavailable.' });
    }

    const buffer = Buffer.from(await blob.arrayBuffer());
    const detected = detectImageType(buffer);
    const contentType = detected?.mime || blob.type || 'application/octet-stream';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).send(buffer);
  } catch {
    return res.status(500).json({ error: 'Unable to retrieve property image.' });
  }
}

module.exports = {
  uploadPropertyImages,
  setPrimaryPropertyImage,
  deletePropertyImage,
  streamPublicPropertyImage,
};

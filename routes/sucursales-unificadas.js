const express = require('express');
const router = express.Router();
const { authenticate, requirePermission } = require('../middleware/auth');
const unified = require('../services/branches-unified');

router.get('/', authenticate, requirePermission(['view_sucursales', 'view_zonas', 'view_dashboard', 'view_grupos']), async (req, res) => {
  if (!unified.enabled()) return res.status(404).json({ error: 'La vista unificada no está activa.' });
  try {
    res.json(await unified.list());
  } catch (err) {
    console.error('Error al cargar la vista unificada de sucursales:', err);
    res.status(503).json({ error: 'No se pudo cargar la vista unificada. Se conserva el comportamiento anterior.' });
  }
});

module.exports = router;

/**
 * Archivo documental de la organización (art. 34.9 ET).
 *
 * Guarda el documento que organiza el registro de jornada —acuerdo de empresa,
 * convenio o decisión del empresario previa consulta a la representación— y los
 * pactos escritos asociados, como los de horas complementarias del art. 12.5.
 *
 * Tres decisiones que conviene explicar:
 *
 *  · La subida entra como cuerpo BINARIO con los metadatos en la query, no como
 *    multipart. Evita añadir una dependencia de parseo de formularios para un
 *    único formulario, y el límite de tamaño lo aplica Express antes de que el
 *    fichero llegue a memoria completa.
 *
 *  · El tipo se comprueba por la firma del contenido, no por lo que declare el
 *    navegador, y todo se sirve como adjunto con `X-Content-Type-Options: nosniff`
 *    para que nada pueda ejecutarse en el dominio de la aplicación.
 *
 *  · La plantilla puede CONSULTAR los documentos de alcance general. No es una
 *    concesión: el documento que establece cómo se registra su jornada les afecta
 *    directamente, y esconderlo sería difícil de defender.
 */
import { Router } from 'express';
import express from 'express';
import { z } from 'zod';
import crypto from 'node:crypto';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth, requireRole, requireStaffRead } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { audit } from '../services/audit.js';
import { ALLOWED_LABELS, detectFileType, safeFilename } from '../services/fileType.js';

export const documentsRouter = Router();

documentsRouter.use(requireAuth);

const MAX_BYTES = 10 * 1024 * 1024;

/** Documentos que cualquiera de la organización puede consultar. */
const GENERAL_KINDS = [
  'acuerdo_registro',
  'convenio',
  'consulta_representacion',
  'instruccion_interna',
];

const KIND_LABEL = {
  acuerdo_registro: 'Acuerdo que organiza el registro (art. 34.9 ET)',
  convenio: 'Convenio colectivo',
  pacto_complementarias: 'Pacto de horas complementarias (art. 12.5 ET)',
  consulta_representacion: 'Consulta a la representación legal',
  instruccion_interna: 'Instrucciones internas de uso',
  otro: 'Otro documento',
};

function resolveOrgId(req) {
  if (req.currentUser.role === 'superadmin') {
    const provided = req.query.orgId ? Number(req.query.orgId) : null;
    return Number.isInteger(provided) ? provided : null;
  }
  return req.currentUser.org_id;
}

const toDto = (r) => ({
  id: r.id,
  kind: r.kind,
  kindLabel: KIND_LABEL[r.kind] ?? r.kind,
  title: r.title,
  filename: r.filename,
  mimeType: r.mime_type,
  byteSize: Number(r.byte_size),
  sha256: r.sha256,
  effectiveFrom: r.effective_from,
  effectiveTo: r.effective_to,
  targetUserId: r.target_user_id,
  targetName: r.target_name ?? null,
  notes: r.notes,
  uploadedBy: r.uploaded_by_name ?? null,
  createdAt: r.created_at,
  archivedAt: r.archived_at,
});

// ---------- Listado ----------
// Sin contenido: un listado que arrastrase los binarios sería inmanejable.
documentsRouter.get('/', async (req, res, next) => {
  try {
    const orgId = resolveOrgId(req);
    if (!orgId) return res.status(400).json({ error: 'Falta orgId' });

    const isStaff = ['admin', 'superadmin', 'worker_rep'].includes(req.currentUser.role);
    if (!isStaff && orgId !== req.currentUser.org_id) {
      return res.status(403).json({ error: 'Permisos insuficientes' });
    }

    // La plantilla ve los documentos generales y, además, sus propios pactos.
    const scope = isStaff
      ? { sql: '', params: [] }
      : {
          sql: ' AND (d.kind = ANY($2) OR d.target_user_id = $3)',
          params: [GENERAL_KINDS, req.currentUser.id],
        };

    const { rows } = await query(
      `SELECT d.id, d.kind, d.title, d.filename, d.mime_type, d.byte_size, d.sha256,
              to_char(d.effective_from, 'YYYY-MM-DD') AS effective_from,
              to_char(d.effective_to,   'YYYY-MM-DD') AS effective_to,
              d.target_user_id, d.notes, d.created_at, d.archived_at,
              t.full_name AS target_name, u.full_name AS uploaded_by_name
         FROM org_documents d
         LEFT JOIN users t ON t.id = d.target_user_id
         LEFT JOIN users u ON u.id = d.uploaded_by
        WHERE d.org_id = $1${scope.sql}
        ORDER BY d.archived_at NULLS FIRST, d.created_at DESC`,
      [orgId, ...scope.params]
    );

    // Señal de cumplimiento: si no consta el acuerdo del art. 34.9, el registro
    // puede ser impecable y el requerimiento seguir incumplido.
    const hasAgreement = rows.some(
      (r) => r.kind === 'acuerdo_registro' && !r.archived_at
    );

    res.json({ documents: rows.map(toDto), hasAgreement, maxBytes: MAX_BYTES });
  } catch (err) {
    next(err);
  }
});

// ---------- Subida ----------
const uploadSchema = z.object({
  kind: z.enum([
    'acuerdo_registro',
    'convenio',
    'pacto_complementarias',
    'consulta_representacion',
    'instruccion_interna',
    'otro',
  ]),
  title: z.string().trim().min(3).max(200),
  filename: z.string().trim().min(1).max(200),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  targetUserId: z.coerce.number().int().positive().optional(),
  notes: z.string().trim().max(1000).optional(),
  orgId: z.coerce.number().int().positive().optional(),
});

documentsRouter.post(
  '/',
  requireRole('admin', 'superadmin'),
  // `type: () => true`: el navegador manda el Content-Type real del fichero y no
  // se puede enumerar aquí; el tipo se valida después por su firma binaria.
  express.raw({ type: () => true, limit: MAX_BYTES }),
  validate(uploadSchema, 'query'),
  async (req, res, next) => {
    try {
      const meta = req.validatedQuery;
      const orgId = resolveOrgId(req);
      if (!orgId) return res.status(400).json({ error: 'Falta orgId' });
      if (req.currentUser.role === 'admin' && orgId !== req.currentUser.org_id) {
        return res.status(403).json({ error: 'No puedes subir documentos a otra organización' });
      }

      const body = req.body;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        return res.status(400).json({ error: 'No ha llegado ningún fichero' });
      }

      const type = detectFileType(body, meta.filename);
      if (!type) {
        return res.status(415).json({
          error: `El fichero no es de un tipo admitido. Se aceptan ${ALLOWED_LABELS}.`,
        });
      }

      if (meta.kind === 'pacto_complementarias' && !meta.targetUserId) {
        return res.status(400).json({
          error: 'Un pacto de horas complementarias es individual: indica a quién corresponde',
        });
      }

      const sha256 = crypto.createHash('sha256').update(body).digest('hex');

      const id = await withTransaction(async (client) => {
        if (meta.targetUserId) {
          const { rows } = await client.query(
            'SELECT id, part_time FROM users WHERE id = $1 AND org_id = $2',
            [meta.targetUserId, orgId]
          );
          if (!rows[0]) {
            const err = new Error('Esa persona no pertenece a la organización');
            err.statusCode = 404;
            throw err;
          }
          if (meta.kind === 'pacto_complementarias' && !rows[0].part_time) {
            const err = new Error(
              'Las horas complementarias solo existen en contratos a tiempo parcial: ' +
              'revisa la ficha de esa persona'
            );
            err.statusCode = 400;
            throw err;
          }
        }

        const ins = await client.query(
          `INSERT INTO org_documents
             (org_id, kind, title, filename, mime_type, byte_size, sha256, content,
              effective_from, effective_to, target_user_id, notes, uploaded_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
           RETURNING id`,
          [
            orgId, meta.kind, meta.title, safeFilename(meta.filename, `documento.${type.ext}`),
            type.mime, body.length, sha256, body,
            meta.effectiveFrom ?? null, meta.effectiveTo ?? null,
            meta.targetUserId ?? null, meta.notes ?? null, req.currentUser.id,
          ]
        );

        await audit(client, {
          orgId,
          actorUserId: req.currentUser.id,
          targetUserId: meta.targetUserId ?? null,
          action: 'document_upload',
          entity: 'org_document',
          entityId: ins.rows[0].id,
          newValue: {
            kind: meta.kind,
            title: meta.title,
            filename: meta.filename,
            bytes: body.length,
            sha256,
          },
          reason: `Alta de documentación: ${KIND_LABEL[meta.kind] ?? meta.kind}`,
        });

        return ins.rows[0].id;
      });

      res.status(201).json({ ok: true, id, sha256, bytes: body.length, mimeType: type.mime });
    } catch (err) {
      // El límite de Express llega como error propio; conviene un mensaje claro.
      if (err.type === 'entity.too.large') {
        return res.status(413).json({ error: 'El fichero supera los 10 MB permitidos' });
      }
      next(err);
    }
  }
);

// ---------- Descarga ----------
documentsRouter.get('/:id/content', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID no válido' });

    const { rows } = await query(
      `SELECT id, org_id, kind, title, filename, mime_type, content, target_user_id
         FROM org_documents WHERE id = $1`,
      [id]
    );
    const doc = rows[0];
    if (!doc) return res.status(404).json({ error: 'Documento no encontrado' });

    const isStaff = ['admin', 'superadmin', 'worker_rep'].includes(req.currentUser.role);
    const sameOrg = doc.org_id === req.currentUser.org_id;
    const mine = doc.target_user_id === req.currentUser.id;
    const general = GENERAL_KINDS.includes(doc.kind);

    const allowed =
      req.currentUser.role === 'superadmin' || (sameOrg && (isStaff || general || mine));
    if (!allowed) return res.status(403).json({ error: 'Permisos insuficientes' });

    // Toda descarga queda registrada: son documentos que pueden contener datos de
    // terceros, y en el caso de la representación legal el rastro es exigible.
    await withTransaction((client) =>
      audit(client, {
        orgId: doc.org_id,
        actorUserId: req.currentUser.id,
        targetUserId: doc.target_user_id,
        action: req.currentUser.role === 'worker_rep' ? 'worker_rep_access' : 'document_download',
        entity: 'org_document',
        entityId: doc.id,
        newValue: { title: doc.title, kind: doc.kind },
        reason: 'Descarga de documentación de la organización',
      })
    );

    // Siempre como adjunto y sin sniffing: nada de lo subido puede llegar a
    // ejecutarse en el dominio de la aplicación.
    res.setHeader('Content-Type', doc.mime_type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename(doc.filename)}"`);
    res.send(doc.content);
  } catch (err) {
    next(err);
  }
});

// ---------- Cerrar la vigencia (archivar) ----------
// Un acuerdo sustituido no se borra: lo que importa en una inspección es qué
// documento regía en el periodo revisado.
documentsRouter.post('/:id/archive', requireRole('admin', 'superadmin'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID no válido' });

    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        'SELECT id, org_id, title, archived_at FROM org_documents WHERE id = $1 FOR UPDATE',
        [id]
      );
      const doc = rows[0];
      if (!doc) return { error: 404, message: 'Documento no encontrado' };
      if (req.currentUser.role === 'admin' && doc.org_id !== req.currentUser.org_id) {
        return { error: 403, message: 'Ese documento no es de tu organización' };
      }
      if (doc.archived_at) return { error: 400, message: 'Ese documento ya está archivado' };

      await client.query(
        `UPDATE org_documents
            SET archived_at = NOW(),
                effective_to = COALESCE(effective_to, CURRENT_DATE)
          WHERE id = $1`,
        [id]
      );
      await audit(client, {
        orgId: doc.org_id,
        actorUserId: req.currentUser.id,
        action: 'document_archive',
        entity: 'org_document',
        entityId: id,
        newValue: { title: doc.title },
        reason: 'Cierre de vigencia de la documentación',
      });
      return {};
    });

    if (result.error) return res.status(result.error).json({ error: result.message });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------- Borrado ----------
// Se permite porque un documento subido por error no debe quedarse para siempre,
// y porque esto NO es el registro de jornada: es documentación de apoyo. Queda en
// la auditoría con su título y su huella, así que el borrado también es trazable.
documentsRouter.delete('/:id', requireRole('admin', 'superadmin'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID no válido' });

    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        'SELECT id, org_id, kind, title, sha256 FROM org_documents WHERE id = $1 FOR UPDATE',
        [id]
      );
      const doc = rows[0];
      if (!doc) return { error: 404, message: 'Documento no encontrado' };
      if (req.currentUser.role === 'admin' && doc.org_id !== req.currentUser.org_id) {
        return { error: 403, message: 'Ese documento no es de tu organización' };
      }

      await client.query('DELETE FROM org_documents WHERE id = $1', [id]);
      await audit(client, {
        orgId: doc.org_id,
        actorUserId: req.currentUser.id,
        action: 'document_delete',
        entity: 'org_document',
        entityId: id,
        oldValue: { kind: doc.kind, title: doc.title, sha256: doc.sha256 },
        reason: 'Eliminación de documentación de la organización',
      });
      return {};
    });

    if (result.error) return res.status(result.error).json({ error: result.message });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Se exporta para que el panel pueda etiquetar sin duplicar los literales.
export { KIND_LABEL };

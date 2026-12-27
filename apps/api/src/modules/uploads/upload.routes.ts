import { uploadRequestSchema } from '@hm/shared';
import { route } from '../../platform/http';
import { createUpload } from './upload.service';

export const uploadRoutes = [
  route({
    id: 'createUpload',
    method: 'post',
    path: '/uploads',
    access: 'any',
    status: 201,
    body: uploadRequestSchema,
    handle: ({ deps, actor, body }) => createUpload(deps, actor, body),
  }),
];

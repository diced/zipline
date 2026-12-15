import { ApiError } from '@/lib/api/errors';
import { db } from '@/lib/db';
import {
  File,
  fileColumns,
  filePasswordExtra,
  fileSchema,
  formatPublicFiles,
  isCompleteFile,
} from '@/lib/db/models/file';
import { findOpenFolderFileRequest } from '@/lib/db/models/fileRequest';
import { Folder, getPublicFolder, getPublicParentChain, publicFolderSchema } from '@/lib/db/models/folder';
import { files } from '@/lib/db/schema';
import { paginationQs } from '@/lib/validation';
import typedPlugin from '@/server/typedPlugin';
import { and, eq } from 'drizzle-orm';
import z from 'zod';

export type ApiServerFolderResponse = {
  folder: Partial<Folder> & { uploadUrl?: string | null };
  page: File[];
  total: number;
  pages: number;
};

export const PATH = '/api/server/folder/:id';
export default typedPlugin(
  async (server) => {
    server.get(
      PATH,
      {
        schema: {
          description: 'Fetch a public folder by ID/name, or resolve an active file request link for it.',
          params: z.object({
            id: z.string(),
          }),
          querystring: paginationQs
            .pick({
              page: true,
              perpage: true,
              sortBy: true,
              order: true,
            })
            .partial({ page: true }),
          response: {
            200: z.object({
              folder: publicFolderSchema.partial(),
              page: z.array(fileSchema),
              total: z.number(),
              pages: z.number(),
            }),
          },
        },
      },
      async (req, res) => {
        const { id } = req.params;

        const folder = await getPublicFolder(id);

        if (!folder || !folder.public) throw new ApiError(9002);

        const uploadUrl = await findOpenFolderFileRequest(folder.id);

        const { page, perpage, sortBy, order } = req.query;
        if (page === undefined && uploadUrl) {
          return res.send({
            folder: {
              id: folder.id,
              name: folder.name,
              public: folder.public,
              uploadUrl,
            },
            page: [],
            total: 0,
            pages: 0,
          });
        }

        const fileFilter = (file: typeof files) =>
          and(eq(file.folderId, folder.id), isCompleteFile(file, folder.userId))!;
        const total = await db.$count(files, fileFilter(files));
        const pages = total === 0 ? 0 : Math.ceil(total / perpage);

        const rows = await db.query.files.findMany({
          columns: fileColumns,
          extras: filePasswordExtra,
          where: { RAW: fileFilter },
          orderBy: (file, { asc, desc }) => (order === 'asc' ? asc(file[sortBy]) : desc(file[sortBy])),
          offset: ((page ?? 1) - 1) * perpage,
          limit: perpage,
          with: { thumbnail: { columns: { path: true } } },
        });

        if (folder.parentId) {
          folder.parent = await getPublicParentChain(folder.parentId);
        }

        return res.send({
          folder: { ...folder, uploadUrl },
          page: formatPublicFiles(rows, folder.id),
          total,
          pages,
        });
      },
    );
  },
  { name: PATH },
);

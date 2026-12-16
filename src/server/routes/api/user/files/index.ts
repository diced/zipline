import { ApiError } from '@/lib/api/errors';
import { config } from '@/lib/config';
import { db } from '@/lib/db';
import {
  fileColumns,
  filePasswordExtra,
  fileRelations,
  fileSchema,
  formatFiles,
  isCompleteFile,
} from '@/lib/db/models/file';
import { getFolderWithOwner } from '@/lib/db/models/folder';
import { getUserIdentity } from '@/lib/db/models/user';
import { files, filesToTags, tags } from '@/lib/db/schema';
import { containsText } from '@/lib/db/utils';
import { canInteract, canManage } from '@/lib/role';
import { paginationQs } from '@/lib/validation';
import { userMiddleware } from '@/server/middleware/user';
import typedPlugin from '@/server/typedPlugin';
import { and, eq, inArray, like, or } from 'drizzle-orm';
import z from 'zod';

const searchFieldSchema = z.enum(['name', 'originalName', 'type', 'tags', 'id']);
const responseSchema = z.object({
  page: z.array(fileSchema),
  search: z
    .object({
      field: searchFieldSchema,
      query: z.union([z.string(), z.array(z.string())]),
    })
    .optional(),
  total: z.number().optional(),
  pages: z.number().optional(),
});

export type FileSearchField = z.infer<typeof searchFieldSchema>;
export type ApiUserFilesResponse = z.infer<typeof responseSchema>;

export const PATH = '/api/user/files';
export default typedPlugin(
  async (server) => {
    server.get(
      PATH,
      {
        schema: {
          description:
            'List, filter, and search files for the authenticated user (or another user if permitted).',
          querystring: paginationQs.extend({
            searchField: searchFieldSchema.optional().default('name'),
            searchQuery: z.string().optional(),
            id: z.string().optional(),
            folder: z.string().optional(),
            fileRequest: z.string().optional(),
          }),
          response: {
            200: responseSchema,
          },
          tags: ['auth'],
        },
        preHandler: [userMiddleware],
      },
      async (req, res) => {
        const user = await getUserIdentity(req.query.id ?? req.user.id);

        if (!user || (user.id !== req.user.id && !canInteract(req.user.role, user.role)))
          throw new ApiError(9002);

        const {
          perpage,
          searchQuery,
          searchField,
          page,
          filter,
          favorite,
          sortBy,
          order,
          folder,
          fileRequest,
        } = req.query;

        let folderId: string | undefined;
        if (folder) {
          const targetFolder = await getFolderWithOwner(folder);
          if (!targetFolder || !canManage(req.user, targetFolder.user)) throw new ApiError(9002);

          folderId = targetFolder.id;
        }

        let fileRequestId: string | undefined;
        if (fileRequest) {
          if (!config.features.fileRequests) throw new ApiError(3020);

          const targetRequest = await db.query.fileRequests.findFirst({
            columns: { id: true, userId: true },
            where: { id: fileRequest },
          });
          if (!targetRequest || targetRequest.userId !== user.id) throw new ApiError(4012);

          fileRequestId = targetRequest.id;
        }

        let tagIds: string[] = [];
        if (searchQuery && searchField === 'tags') {
          tagIds = searchQuery
            .split(',')
            .map((tag) => tag.trim())
            .filter((tag) => tag);

          if (!tagIds.length) return res.send({ page: [], search: { field: searchField, query: tagIds } });

          const ownedTagCount = await db.$count(
            tags,
            and(eq(tags.userId, user.id), inArray(tags.id, tagIds)),
          );
          if (ownedTagCount !== tagIds.length) throw new ApiError(1032);
        }

        const fileFilter = (file: typeof files) =>
          and(
            eq(file.userId, user.id),
            filter === 'dashboard'
              ? or(
                  like(file.type, 'image/%'),
                  like(file.type, 'video/%'),
                  like(file.type, 'audio/%'),
                  like(file.type, 'text/%'),
                )
              : undefined,
            favorite && filter !== 'all' ? eq(file.favorite, true) : undefined,
            folderId ? eq(file.folderId, folderId) : undefined,
            fileRequestId ? eq(file.fileRequestId, fileRequestId) : undefined,
            isCompleteFile(file, user.id),
            searchQuery && searchField !== 'tags' ? containsText(file[searchField], searchQuery) : undefined,
            ...tagIds.map((id) =>
              inArray(
                file.id,
                db.select({ id: filesToTags.fileId }).from(filesToTags).where(eq(filesToTags.tagId, id)),
              ),
            ),
          )!;

        const fileRows = await db.query.files.findMany({
          columns: fileColumns,
          extras: searchQuery ? undefined : filePasswordExtra,
          where: { RAW: fileFilter },
          orderBy: { [sortBy]: order, id: order },
          offset: (page - 1) * perpage,
          limit: perpage,
          with: fileRelations,
        });
        const filePage = formatFiles(fileRows);

        const total = await db.$count(files, fileFilter(files));

        if (searchQuery)
          return res.send({
            page: filePage,
            total,
            pages: Math.ceil(total / perpage),
            search: {
              field: searchField,
              query: searchField === 'tags' ? tagIds : searchQuery,
            },
          });

        return res.send({
          page: filePage,
          total,
          pages: Math.ceil(total / perpage),
        });
      },
    );
  },
  { name: PATH },
);

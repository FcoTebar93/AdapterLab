import { Type, type Static } from '@sinclair/typebox';

export const ProjectSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    name: Type.String({ minLength: 1, maxLength: 120 }),
    description: Type.Union([Type.String(), Type.Null()]),
    createdAt: Type.String({ minLength: 1 }),
    updatedAt: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const CreateProjectRequestSchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 120 }),
    description: Type.Optional(Type.Union([Type.String({ maxLength: 4000 }), Type.Null()])),
  },
  { additionalProperties: false },
);

export const UpdateProjectRequestSchema = Type.Object(
  {
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
    description: Type.Optional(Type.Union([Type.String({ maxLength: 4000 }), Type.Null()])),
  },
  { additionalProperties: false },
);

export const ProjectListResponseSchema = Type.Object(
  {
    items: Type.Array(ProjectSchema),
  },
  { additionalProperties: false },
);

export type Project = Static<typeof ProjectSchema>;
export type CreateProjectRequest = Static<typeof CreateProjectRequestSchema>;
export type UpdateProjectRequest = Static<typeof UpdateProjectRequestSchema>;
export type ProjectListResponse = Static<typeof ProjectListResponseSchema>;

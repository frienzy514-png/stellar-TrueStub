import { gql } from "@apollo/client";
import type { DocumentNode } from "graphql";

/**
 * Stand-in for the GraphQL codegen client preset (`src/graphql/generated`),
 * used only when codegen hasn't been run because no Hasura endpoint was
 * reachable. next.config.ts aliases `@/graphql/generated` here in that case.
 * At runtime it does the same job as the generated `graphql()` tag — turn a
 * query string into a DocumentNode — just without the generated types.
 */
export function graphql(source: string): DocumentNode {
  return gql(source);
}

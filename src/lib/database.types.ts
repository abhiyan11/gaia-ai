/**
 * TypeScript description of the database, matching
 * supabase/migrations/20261214000000_initial_schema.sql.
 *
 * Supabase can generate this file for you (`npx supabase gen types`), but
 * that needs the Supabase CLI logged in to your project. Until then it is
 * written by hand: when you change a migration, update this file too.
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type MessageRole = "system" | "user" | "assistant" | "tool";
export type MessageStatus = "complete" | "streaming" | "interrupted" | "error";
export type UsageStatus =
  | "success"
  | "rate_limited"
  | "provider_error"
  | "timeout"
  | "auth_error"
  | "invalid_request"
  | "refused"
  | "interrupted"
  | "aborted";
export type MemoryKind = "summary" | "decision" | "fact" | "change" | "snippet" | "tool_result";

type Timestamps = { created_at: string; updated_at: string };

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: { id: string; display_name: string | null; avatar_url: string | null } & Timestamps;
        Insert: { id: string; display_name?: string | null; avatar_url?: string | null };
        Update: { display_name?: string | null; avatar_url?: string | null };
        Relationships: [];
      };
      projects: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          description: string;
          instructions: string;
        } & Timestamps;
        Insert: {
          id?: string;
          user_id?: string;
          name: string;
          description?: string;
          instructions?: string;
        };
        Update: { name?: string; description?: string; instructions?: string };
        Relationships: [];
      };
      project_files: {
        Row: {
          id: string;
          project_id: string;
          user_id: string;
          path: string;
          content: string;
          language: string | null;
          size_bytes: number;
        } & Timestamps;
        Insert: {
          id?: string;
          project_id: string;
          user_id?: string;
          path: string;
          content?: string;
          language?: string | null;
        };
        Update: { path?: string; content?: string; language?: string | null };
        Relationships: [];
      };
      conversations: {
        Row: {
          id: string;
          user_id: string;
          project_id: string | null;
          title: string;
          summary: string | null;
          summary_through_message_id: string | null;
          last_message_at: string;
        } & Timestamps;
        Insert: {
          id?: string;
          user_id?: string;
          project_id?: string | null;
          title?: string;
          summary?: string | null;
          summary_through_message_id?: string | null;
        };
        Update: {
          project_id?: string | null;
          title?: string;
          summary?: string | null;
          summary_through_message_id?: string | null;
        };
        Relationships: [];
      };
      messages: {
        Row: {
          id: string;
          conversation_id: string;
          user_id: string;
          role: MessageRole;
          content: string;
          status: MessageStatus;
          provider_id: string | null;
          model: string | null;
          continues_message_id: string | null;
          prompt_tokens: number | null;
          completion_tokens: number | null;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          conversation_id: string;
          user_id?: string;
          role: MessageRole;
          content?: string;
          status?: MessageStatus;
          provider_id?: string | null;
          model?: string | null;
          continues_message_id?: string | null;
          prompt_tokens?: number | null;
          completion_tokens?: number | null;
          metadata?: Json;
        };
        Update: {
          content?: string;
          status?: MessageStatus;
          provider_id?: string | null;
          model?: string | null;
          prompt_tokens?: number | null;
          completion_tokens?: number | null;
          metadata?: Json;
        };
        Relationships: [];
      };
      model_providers: {
        Row: {
          id: string;
          name: string;
          base_url: string | null;
          docs_url: string | null;
          default_priority: number;
          is_enabled: boolean;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      provider_settings: {
        Row: {
          id: string;
          user_id: string;
          provider_id: string;
          priority: number;
          is_enabled: boolean;
          preferred_model: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          user_id?: string;
          provider_id: string;
          priority: number;
          is_enabled?: boolean;
          preferred_model?: string | null;
        };
        Update: { priority?: number; is_enabled?: boolean; preferred_model?: string | null };
        Relationships: [];
      };
      model_usage: {
        Row: {
          id: number;
          user_id: string;
          conversation_id: string | null;
          message_id: string | null;
          provider_id: string;
          model: string;
          status: UsageStatus;
          prompt_tokens: number | null;
          completion_tokens: number | null;
          latency_ms: number | null;
          http_status: number | null;
          error_message: string | null;
          created_at: string;
        };
        Insert: {
          user_id?: string;
          conversation_id?: string | null;
          message_id?: string | null;
          provider_id: string;
          model: string;
          status: UsageStatus;
          prompt_tokens?: number | null;
          completion_tokens?: number | null;
          latency_ms?: number | null;
          http_status?: number | null;
          error_message?: string | null;
        };
        Update: never;
        Relationships: [];
      };
      project_memory: {
        Row: {
          id: string;
          project_id: string;
          user_id: string;
          kind: MemoryKind;
          content: string;
          source_conversation_id: string | null;
          source_message_id: string | null;
          metadata: Json;
        } & Timestamps;
        Insert: {
          id?: string;
          project_id: string;
          user_id?: string;
          kind: MemoryKind;
          content: string;
          source_conversation_id?: string | null;
          source_message_id?: string | null;
          metadata?: Json;
        };
        Update: { kind?: MemoryKind; content?: string; metadata?: Json };
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      owns_project: { Args: { p_project_id: string }; Returns: boolean };
      owns_conversation: { Args: { p_conversation_id: string }; Returns: boolean };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
}

type PublicTables = Database["public"]["Tables"];
export type Tables<T extends keyof PublicTables> = PublicTables[T]["Row"];
export type TablesInsert<T extends keyof PublicTables> = PublicTables[T]["Insert"];
export type TablesUpdate<T extends keyof PublicTables> = PublicTables[T]["Update"];

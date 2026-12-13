/* ------------------------------------------------------------------ */
/*  Typed Supabase Database Schema for Edgebook                       */
/*  Matches supabase/migrations/20261213000001_edgebook_core_schema.sql */
/* ------------------------------------------------------------------ */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type FriendshipStatus = "pending" | "accepted" | "declined" | "blocked";
export type LessonInteractionKind = "like" | "repost" | "save" | "comment";

export interface Database {
  public: {
    Tables: {
      edgebook_profiles: {
        Row: {
          user_id: string;
          google_sub: string | null;
          email: string;
          display_name: string;
          handle: string;
          edge_points: number;
          share_journal_with_friends: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          google_sub?: string | null;
          email: string;
          display_name: string;
          handle: string;
          edge_points?: number;
          share_journal_with_friends?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          google_sub?: string | null;
          email?: string;
          display_name?: string;
          handle?: string;
          edge_points?: number;
          share_journal_with_friends?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      edgebook_preferences: {
        Row: {
          user_id: string;
          theme: string;
          timezone: string;
          preferences: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          theme?: string;
          timezone?: string;
          preferences?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          theme?: string;
          timezone?: string;
          preferences?: Json;
          updated_at?: string;
        };
        Relationships: [];
      };
      edgebook_friendships: {
        Row: {
          id: string;
          requester_id: string;
          addressee_id: string;
          status: FriendshipStatus;
          blocked_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          requester_id: string;
          addressee_id: string;
          status?: FriendshipStatus;
          blocked_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: FriendshipStatus;
          blocked_by?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      edgebook_lessons: {
        Row: {
          id: string;
          author_id: string;
          title: string;
          subtitle: string;
          html: string;
          cover_url: string | null;
          bylines: Json;
          settings: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          author_id: string;
          title: string;
          subtitle?: string;
          html?: string;
          cover_url?: string | null;
          bylines?: Json;
          settings?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          subtitle?: string;
          html?: string;
          cover_url?: string | null;
          bylines?: Json;
          settings?: Json;
          updated_at?: string;
        };
        Relationships: [];
      };
      edgebook_lesson_interactions: {
        Row: {
          id: string;
          lesson_id: string;
          user_id: string;
          kind: LessonInteractionKind;
          body: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          lesson_id: string;
          user_id: string;
          kind: LessonInteractionKind;
          body?: string | null;
          created_at?: string;
        };
        Update: {
          body?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "edgebook_lesson_interactions_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "edgebook_lessons";
            referencedColumns: ["id"];
          },
        ];
      };
      edgebook_journal_sync_meta: {
        Row: {
          user_id: string;
          drive_folder_id: string | null;
          last_drive_sync_at: string | null;
          entry_count: number;
          plan_count: number;
          payload_version: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          drive_folder_id?: string | null;
          last_drive_sync_at?: string | null;
          entry_count?: number;
          plan_count?: number;
          payload_version?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          drive_folder_id?: string | null;
          last_drive_sync_at?: string | null;
          entry_count?: number;
          plan_count?: number;
          payload_version?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      edgebook_backtest_sessions: {
        Row: {
          id: string;
          user_id: string;
          session_id: string;
          session_name: string;
          instruments: Json;
          timeframe: string;
          status: string;
          summary: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          session_id: string;
          session_name: string;
          instruments?: Json;
          timeframe?: string;
          status?: string;
          summary?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          session_name?: string;
          instruments?: Json;
          timeframe?: string;
          status?: string;
          summary?: Json;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

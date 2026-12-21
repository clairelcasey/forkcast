export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      ai_calls: {
        Row: {
          cache_hit: boolean | null;
          cache_read_tokens: number | null;
          cache_write_tokens: number | null;
          cost_usd: number | null;
          created_at: string;
          error: string | null;
          id: string;
          input_tokens: number | null;
          latency_ms: number | null;
          model: string;
          output_tokens: number | null;
          purpose: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          cache_hit?: boolean | null;
          cache_read_tokens?: number | null;
          cache_write_tokens?: number | null;
          cost_usd?: number | null;
          created_at?: string;
          error?: string | null;
          id?: string;
          input_tokens?: number | null;
          latency_ms?: number | null;
          model: string;
          output_tokens?: number | null;
          purpose: string;
          user_id?: string;
        };
        Update: {
          cache_hit?: boolean | null;
          cache_read_tokens?: number | null;
          cache_write_tokens?: number | null;
          cost_usd?: number | null;
          created_at?: string;
          error?: string | null;
          id?: string;
          input_tokens?: number | null;
          latency_ms?: number | null;
          model?: string;
          output_tokens?: number | null;
          purpose?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      allowed_users: {
        Row: {
          created_at: string;
          email: string;
          is_demo: boolean;
          note: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          email: string;
          is_demo?: boolean;
          note?: string | null;
        };
        Update: {
          created_at?: string;
          email?: string;
          is_demo?: boolean;
          note?: string | null;
        };
        Relationships: [];
      };
      connector_calls: {
        Row: {
          client_id: string | null;
          created_at: string;
          error: string | null;
          id: string;
          latency_ms: number | null;
          ok: boolean;
          tool: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          client_id?: string | null;
          created_at?: string;
          error?: string | null;
          id?: string;
          latency_ms?: number | null;
          ok: boolean;
          tool: string;
          user_id?: string;
        };
        Update: {
          client_id?: string | null;
          created_at?: string;
          error?: string | null;
          id?: string;
          latency_ms?: number | null;
          ok?: boolean;
          tool?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      day_targets: {
        Row: {
          calories: number | null;
          created_at: string;
          date: string;
          day_type: string;
          id: string;
          protein_g: number;
          reason: string | null;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          calories?: number | null;
          created_at?: string;
          date: string;
          day_type: string;
          id?: string;
          protein_g: number;
          reason?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          calories?: number | null;
          created_at?: string;
          date?: string;
          day_type?: string;
          id?: string;
          protein_g?: number;
          reason?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      eval_cases: {
        Row: {
          created_at: string;
          expected_calories: number;
          expected_items: NonNullable<Json>;
          expected_protein_g: number;
          id: string;
          input_text: string;
          notes: string | null;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          expected_calories: number;
          expected_items?: NonNullable<Json>;
          expected_protein_g: number;
          id?: string;
          input_text: string;
          notes?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          expected_calories?: number;
          expected_items?: NonNullable<Json>;
          expected_protein_g?: number;
          id?: string;
          input_text?: string;
          notes?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      foods: {
        Row: {
          brand: string | null;
          calories: number;
          carbs_g: number | null;
          created_at: string;
          fat_g: number | null;
          id: string;
          name: string;
          protein_g: number;
          provider: string;
          provider_id: string;
          raw: Json | null;
          serving_size: number | null;
          serving_unit: string | null;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          brand?: string | null;
          calories: number;
          carbs_g?: number | null;
          created_at?: string;
          fat_g?: number | null;
          id?: string;
          name: string;
          protein_g: number;
          provider: string;
          provider_id: string;
          raw?: Json | null;
          serving_size?: number | null;
          serving_unit?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          brand?: string | null;
          calories?: number;
          carbs_g?: number | null;
          created_at?: string;
          fat_g?: number | null;
          id?: string;
          name?: string;
          protein_g?: number;
          provider?: string;
          provider_id?: string;
          raw?: Json | null;
          serving_size?: number | null;
          serving_unit?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      meal_logs: {
        Row: {
          calories: number;
          carbs_g: number | null;
          client_id: string | null;
          confidence: string | null;
          created_at: string;
          edited: boolean | null;
          fat_g: number | null;
          id: string;
          input_text: string | null;
          items: NonNullable<Json>;
          local_date: string;
          logged_at: string;
          modifiers: Json | null;
          nutrients: Json | null;
          parse_ms: number | null;
          parsed_calories: number | null;
          parsed_items: Json | null;
          parsed_protein_g: number | null;
          parsed_source: string | null;
          portion: number;
          protein_g: number;
          saved_meal_id: string | null;
          source: string;
          timezone: string;
          updated_at: string;
          user_id: string;
          via: string;
        };
        ComputedFields: never;
        Insert: {
          calories: number;
          carbs_g?: number | null;
          client_id?: string | null;
          confidence?: string | null;
          created_at?: string;
          edited?: boolean | null;
          fat_g?: number | null;
          id?: string;
          input_text?: string | null;
          items?: NonNullable<Json>;
          local_date: string;
          logged_at?: string;
          modifiers?: Json | null;
          nutrients?: Json | null;
          parse_ms?: number | null;
          parsed_calories?: number | null;
          parsed_items?: Json | null;
          parsed_protein_g?: number | null;
          parsed_source?: string | null;
          portion?: number;
          protein_g: number;
          saved_meal_id?: string | null;
          source: string;
          timezone: string;
          updated_at?: string;
          user_id?: string;
          via?: string;
        };
        Update: {
          calories?: number;
          carbs_g?: number | null;
          client_id?: string | null;
          confidence?: string | null;
          created_at?: string;
          edited?: boolean | null;
          fat_g?: number | null;
          id?: string;
          input_text?: string | null;
          items?: NonNullable<Json>;
          local_date?: string;
          logged_at?: string;
          modifiers?: Json | null;
          nutrients?: Json | null;
          parse_ms?: number | null;
          parsed_calories?: number | null;
          parsed_items?: Json | null;
          parsed_protein_g?: number | null;
          parsed_source?: string | null;
          portion?: number;
          protein_g?: number;
          saved_meal_id?: string | null;
          source?: string;
          timezone?: string;
          updated_at?: string;
          user_id?: string;
          via?: string;
        };
        Relationships: [
          {
            foreignKeyName: "meal_logs_saved_meal_id_fkey";
            columns: ["saved_meal_id"];
            isOneToOne: false;
            referencedRelation: "saved_meals";
            referencedColumns: ["id"];
          },
        ];
      };
      places: {
        Row: {
          created_at: string;
          google_place_id: string | null;
          id: string;
          is_chain: boolean;
          menu_snapshot: Json | null;
          menu_snapshot_at: string | null;
          name: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          google_place_id?: string | null;
          id?: string;
          is_chain?: boolean;
          menu_snapshot?: Json | null;
          menu_snapshot_at?: string | null;
          name: string;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          google_place_id?: string | null;
          id?: string;
          is_chain?: boolean;
          menu_snapshot?: Json | null;
          menu_snapshot_at?: string | null;
          name?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          baseline_calories: number | null;
          calorie_floor: number;
          created_at: string;
          display_name: string | null;
          fiber_target_g: number;
          is_demo: boolean;
          long_run_distance_m: number;
          max_loss_lb_per_week: number;
          protein_long_run_g: number;
          protein_rest_g: number;
          protein_run_g: number;
          protein_strength_g: number;
          recipe_units: string;
          rest_day_deficit: number;
          timezone: string;
          timezone_auto: boolean;
          units: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          baseline_calories?: number | null;
          calorie_floor?: number;
          created_at?: string;
          display_name?: string | null;
          fiber_target_g?: number;
          is_demo?: boolean;
          long_run_distance_m?: number;
          max_loss_lb_per_week?: number;
          protein_long_run_g?: number;
          protein_rest_g?: number;
          protein_run_g?: number;
          protein_strength_g?: number;
          recipe_units?: string;
          rest_day_deficit?: number;
          timezone?: string;
          timezone_auto?: boolean;
          units?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          baseline_calories?: number | null;
          calorie_floor?: number;
          created_at?: string;
          display_name?: string | null;
          fiber_target_g?: number;
          is_demo?: boolean;
          long_run_distance_m?: number;
          max_loss_lb_per_week?: number;
          protein_long_run_g?: number;
          protein_rest_g?: number;
          protein_run_g?: number;
          protein_strength_g?: number;
          recipe_units?: string;
          rest_day_deficit?: number;
          timezone?: string;
          timezone_auto?: boolean;
          units?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      recipes: {
        Row: {
          archived: boolean;
          created_at: string;
          id: string;
          image_url: string | null;
          ingredients: NonNullable<Json>;
          notes: string | null;
          servings: number;
          source_url: string | null;
          steps: Json | null;
          title: string;
          updated_at: string;
          user_id: string;
          yield_text: string | null;
        };
        ComputedFields: never;
        Insert: {
          archived?: boolean;
          created_at?: string;
          id?: string;
          image_url?: string | null;
          ingredients: NonNullable<Json>;
          notes?: string | null;
          servings: number;
          source_url?: string | null;
          steps?: Json | null;
          title: string;
          updated_at?: string;
          user_id?: string;
          yield_text?: string | null;
        };
        Update: {
          archived?: boolean;
          created_at?: string;
          id?: string;
          image_url?: string | null;
          ingredients?: NonNullable<Json>;
          notes?: string | null;
          servings?: number;
          source_url?: string | null;
          steps?: Json | null;
          title?: string;
          updated_at?: string;
          user_id?: string;
          yield_text?: string | null;
        };
        Relationships: [];
      };
      saved_meals: {
        Row: {
          archived: boolean;
          calories: number;
          carbs_g: number | null;
          created_at: string;
          embedding: string | null;
          fat_g: number | null;
          id: string;
          items: NonNullable<Json>;
          last_used_at: string | null;
          match_key: string | null;
          name: string;
          nickname: string | null;
          photo_path: string | null;
          place_id: string | null;
          protein_g: number;
          recipe_id: string | null;
          superseded_by: string | null;
          updated_at: string;
          use_count: number;
          user_id: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          archived?: boolean;
          calories?: number;
          carbs_g?: number | null;
          created_at?: string;
          embedding?: string | null;
          fat_g?: number | null;
          id?: string;
          items?: NonNullable<Json>;
          last_used_at?: string | null;
          match_key?: string | null;
          name: string;
          nickname?: string | null;
          photo_path?: string | null;
          place_id?: string | null;
          protein_g?: number;
          recipe_id?: string | null;
          superseded_by?: string | null;
          updated_at?: string;
          use_count?: number;
          user_id?: string;
          version?: number;
        };
        Update: {
          archived?: boolean;
          calories?: number;
          carbs_g?: number | null;
          created_at?: string;
          embedding?: string | null;
          fat_g?: number | null;
          id?: string;
          items?: NonNullable<Json>;
          last_used_at?: string | null;
          match_key?: string | null;
          name?: string;
          nickname?: string | null;
          photo_path?: string | null;
          place_id?: string | null;
          protein_g?: number;
          recipe_id?: string | null;
          superseded_by?: string | null;
          updated_at?: string;
          use_count?: number;
          user_id?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "saved_meals_place_id_fkey";
            columns: ["place_id"];
            isOneToOne: false;
            referencedRelation: "places";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "saved_meals_recipe_id_fkey";
            columns: ["recipe_id"];
            isOneToOne: false;
            referencedRelation: "recipes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "saved_meals_superseded_by_fkey";
            columns: ["superseded_by"];
            isOneToOne: false;
            referencedRelation: "saved_meals";
            referencedColumns: ["id"];
          },
        ];
      };
      skin_logs: {
        Row: {
          areas: string[];
          count: number | null;
          created_at: string;
          id: string;
          kind: string;
          local_date: string;
          logged_at: string;
          note: string | null;
          updated_at: string;
          user_id: string;
          via: string;
        };
        ComputedFields: never;
        Insert: {
          areas?: string[];
          count?: number | null;
          created_at?: string;
          id?: string;
          kind: string;
          local_date: string;
          logged_at?: string;
          note?: string | null;
          updated_at?: string;
          user_id?: string;
          via?: string;
        };
        Update: {
          areas?: string[];
          count?: number | null;
          created_at?: string;
          id?: string;
          kind?: string;
          local_date?: string;
          logged_at?: string;
          note?: string | null;
          updated_at?: string;
          user_id?: string;
          via?: string;
        };
        Relationships: [];
      };
      strava_connections: {
        Row: {
          access_token_encrypted: string | null;
          athlete_id: number;
          created_at: string;
          expires_at: string | null;
          last_synced_at: string | null;
          refresh_token_encrypted: string;
          scopes: string[];
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          access_token_encrypted?: string | null;
          athlete_id: number;
          created_at?: string;
          expires_at?: string | null;
          last_synced_at?: string | null;
          refresh_token_encrypted: string;
          scopes?: string[];
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          access_token_encrypted?: string | null;
          athlete_id?: number;
          created_at?: string;
          expires_at?: string | null;
          last_synced_at?: string | null;
          refresh_token_encrypted?: string;
          scopes?: string[];
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      weigh_ins: {
        Row: {
          created_at: string;
          id: string;
          measured_at: string;
          source: string;
          updated_at: string;
          user_id: string;
          weight_kg: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          measured_at: string;
          source?: string;
          updated_at?: string;
          user_id?: string;
          weight_kg: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          measured_at?: string;
          source?: string;
          updated_at?: string;
          user_id?: string;
          weight_kg?: number;
        };
        Relationships: [];
      };
      workouts: {
        Row: {
          calories_estimate: number | null;
          created_at: string;
          distance_m: number | null;
          duration_s: number | null;
          id: string;
          local_date: string;
          note: string | null;
          source: string;
          started_at: string;
          strava_activity_id: number | null;
          type: string;
          updated_at: string;
          user_id: string;
          via: string;
        };
        ComputedFields: never;
        Insert: {
          calories_estimate?: number | null;
          created_at?: string;
          distance_m?: number | null;
          duration_s?: number | null;
          id?: string;
          local_date: string;
          note?: string | null;
          source: string;
          started_at: string;
          strava_activity_id?: number | null;
          type: string;
          updated_at?: string;
          user_id?: string;
          via?: string;
        };
        Update: {
          calories_estimate?: number | null;
          created_at?: string;
          distance_m?: number | null;
          duration_s?: number | null;
          id?: string;
          local_date?: string;
          note?: string | null;
          source?: string;
          started_at?: string;
          strava_activity_id?: number | null;
          type?: string;
          updated_at?: string;
          user_id?: string;
          via?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      delete_my_account: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      hook_before_user_created: { Args: { event: Json }; Returns: Json };
      mark_strava_synced: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      record_saved_meal: {
        Args: {
          p_calories: number;
          p_items: Json;
          p_match_key: string;
          p_name: string;
          p_protein_g: number;
        };
        Returns: string;
      };
      save_recipe: {
        Args: {
          p_calories: number;
          p_ingredients: Json;
          p_items: Json;
          p_match_key: string;
          p_nickname: string;
          p_notes: string;
          p_protein_g: number;
          p_recipe_id: string;
          p_servings: number;
          p_source_url: string;
          p_steps?: Json;
          p_title: string;
          p_yield_text: string;
        };
        Returns: Json;
      };
      save_strava_connection: {
        Args: {
          p_access_token_encrypted: string;
          p_athlete_id: number;
          p_expires_at: string;
          p_refresh_token_encrypted: string;
          p_scopes: string[];
        };
        Returns: undefined;
      };
      search_saved_meals: {
        Args: { p_limit?: number; p_query: string };
        Returns: {
          calories: number;
          id: string;
          items: Json;
          last_used_at: string;
          name: string;
          nickname: string;
          protein_g: number;
          recipe_id: string;
          score: number;
          use_count: number;
        }[];
      };
      strava_tokens: {
        Args: Record<PropertyKey, never>;
        Returns: {
          access_token_encrypted: string;
          athlete_id: number;
          expires_at: string;
          refresh_token_encrypted: string;
        }[];
      };
      use_saved_meal: { Args: { p_id: string }; Returns: string };
      version_saved_meal: {
        Args: {
          p_calories: number;
          p_id: string;
          p_items: Json;
          p_protein_g: number;
        };
        Returns: string;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  "public"
>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;

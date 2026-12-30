export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      admin_api_tokens: {
        Row: {
          created_at: string
          expires_at: string | null
          id: string
          last_used_at: string | null
          name: string
          revoked_at: string | null
          scope: string
          token_hash: string
          token_prefix: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string | null
          id?: string
          last_used_at?: string | null
          name: string
          revoked_at?: string | null
          scope?: string
          token_hash: string
          token_prefix: string
        }
        Update: {
          created_at?: string
          expires_at?: string | null
          id?: string
          last_used_at?: string | null
          name?: string
          revoked_at?: string | null
          scope?: string
          token_hash?: string
          token_prefix?: string
        }
        Relationships: []
      }
      admin_users: {
        Row: {
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      business_cd_details: {
        Row: {
          apy: number
          apy_rate_variability: Database["public"]["Enums"]["apy_rate_variability_enum"]
          apy_tiers: Json | null
          auto_renew: boolean
          compounding_frequency: Database["public"]["Enums"]["compounding_frequency_enum"]
          early_withdrawal_penalty_days: number | null
          listing_id: string
          maturity_date: string | null
          minimum_balance_to_earn_apy: number
          term_months: number
        }
        ComputedFields: never
        Insert: {
          apy: number
          apy_rate_variability?: Database["public"]["Enums"]["apy_rate_variability_enum"]
          apy_tiers?: Json | null
          auto_renew?: boolean
          compounding_frequency?: Database["public"]["Enums"]["compounding_frequency_enum"]
          early_withdrawal_penalty_days?: number | null
          listing_id: string
          maturity_date?: string | null
          minimum_balance_to_earn_apy?: number
          term_months: number
        }
        Update: {
          apy?: number
          apy_rate_variability?: Database["public"]["Enums"]["apy_rate_variability_enum"]
          apy_tiers?: Json | null
          auto_renew?: boolean
          compounding_frequency?: Database["public"]["Enums"]["compounding_frequency_enum"]
          early_withdrawal_penalty_days?: number | null
          listing_id?: string
          maturity_date?: string | null
          minimum_balance_to_earn_apy?: number
          term_months?: number
        }
        Relationships: [
          {
            foreignKeyName: "business_cd_details_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: true
            referencedRelation: "business_deposit_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      business_checking_details: {
        Row: {
          accounting_integration_available: boolean
          ach_debit_block_available: boolean
          apy_default: number | null
          apy_max: number | null
          atm_fee_reimbursement: boolean
          atm_fee_reimbursement_limit: number | null
          atm_network: string | null
          bill_pay_available: boolean
          cash_deposit_available: boolean | null
          cash_deposit_fee_per_100: number | null
          check_writing_available: boolean
          corporate_card_available: boolean
          daily_debit_limit: number | null
          expense_integration_available: boolean
          free_domestic_wires_per_month: number | null
          free_transactions_per_month: number | null
          incoming_domestic_wire_fee: number | null
          incoming_international_wire_fee: number | null
          interest_bearing: boolean
          listing_id: string
          monthly_cash_deposit_limit: number | null
          multicurrency_support: boolean
          multiple_user_logins_supported: boolean | null
          outgoing_domestic_wire_fee: number | null
          outgoing_international_wire_fee: number | null
          overdraft_line_of_credit_available: boolean
          overdraft_protection_available: boolean
          per_transaction_fee_after_limit: number | null
          physical_debit_card_available: boolean
          positive_pay_available: boolean
          remote_deposit_capture: boolean
          role_based_permissions_supported: boolean | null
          rtp_network: Database["public"]["Enums"]["rtp_network_enum"] | null
          rtp_supported: boolean | null
          savings_buckets_supported: boolean
          sub_accounts_supported: boolean
          tax_integration_available: boolean
          virtual_cards_available: boolean
        }
        ComputedFields: never
        Insert: {
          accounting_integration_available?: boolean
          ach_debit_block_available?: boolean
          apy_default?: number | null
          apy_max?: number | null
          atm_fee_reimbursement?: boolean
          atm_fee_reimbursement_limit?: number | null
          atm_network?: string | null
          bill_pay_available?: boolean
          cash_deposit_available?: boolean | null
          cash_deposit_fee_per_100?: number | null
          check_writing_available?: boolean
          corporate_card_available?: boolean
          daily_debit_limit?: number | null
          expense_integration_available?: boolean
          free_domestic_wires_per_month?: number | null
          free_transactions_per_month?: number | null
          incoming_domestic_wire_fee?: number | null
          incoming_international_wire_fee?: number | null
          interest_bearing?: boolean
          listing_id: string
          monthly_cash_deposit_limit?: number | null
          multicurrency_support?: boolean
          multiple_user_logins_supported?: boolean | null
          outgoing_domestic_wire_fee?: number | null
          outgoing_international_wire_fee?: number | null
          overdraft_line_of_credit_available?: boolean
          overdraft_protection_available?: boolean
          per_transaction_fee_after_limit?: number | null
          physical_debit_card_available?: boolean
          positive_pay_available?: boolean
          remote_deposit_capture?: boolean
          role_based_permissions_supported?: boolean | null
          rtp_network?: Database["public"]["Enums"]["rtp_network_enum"] | null
          rtp_supported?: boolean | null
          savings_buckets_supported?: boolean
          sub_accounts_supported?: boolean
          tax_integration_available?: boolean
          virtual_cards_available?: boolean
        }
        Update: {
          accounting_integration_available?: boolean
          ach_debit_block_available?: boolean
          apy_default?: number | null
          apy_max?: number | null
          atm_fee_reimbursement?: boolean
          atm_fee_reimbursement_limit?: number | null
          atm_network?: string | null
          bill_pay_available?: boolean
          cash_deposit_available?: boolean | null
          cash_deposit_fee_per_100?: number | null
          check_writing_available?: boolean
          corporate_card_available?: boolean
          daily_debit_limit?: number | null
          expense_integration_available?: boolean
          free_domestic_wires_per_month?: number | null
          free_transactions_per_month?: number | null
          incoming_domestic_wire_fee?: number | null
          incoming_international_wire_fee?: number | null
          interest_bearing?: boolean
          listing_id?: string
          monthly_cash_deposit_limit?: number | null
          multicurrency_support?: boolean
          multiple_user_logins_supported?: boolean | null
          outgoing_domestic_wire_fee?: number | null
          outgoing_international_wire_fee?: number | null
          overdraft_line_of_credit_available?: boolean
          overdraft_protection_available?: boolean
          per_transaction_fee_after_limit?: number | null
          physical_debit_card_available?: boolean
          positive_pay_available?: boolean
          remote_deposit_capture?: boolean
          role_based_permissions_supported?: boolean | null
          rtp_network?: Database["public"]["Enums"]["rtp_network_enum"] | null
          rtp_supported?: boolean | null
          savings_buckets_supported?: boolean
          sub_accounts_supported?: boolean
          tax_integration_available?: boolean
          virtual_cards_available?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "business_checking_details_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: true
            referencedRelation: "business_deposit_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      business_deposit_account_features: {
        Row: {
          as_of: string | null
          category: Database["public"]["Enums"]["feature_category_enum"]
          created_at: string
          description: string
          id: string
          limit_key: string | null
          limits: Json | null
          listing_id: string
          plan_tier_id: string | null
          sort_order: number | null
          source: string
          source_page: string | null
          source_url: string | null
          tsv: unknown
          value: number | null
          value_unit: string | null
        }
        ComputedFields: never
        Insert: {
          as_of?: string | null
          category: Database["public"]["Enums"]["feature_category_enum"]
          created_at?: string
          description: string
          id?: string
          limit_key?: string | null
          limits?: Json | null
          listing_id: string
          plan_tier_id?: string | null
          sort_order?: number | null
          source?: string
          source_page?: string | null
          source_url?: string | null
          tsv?: never
          value?: number | null
          value_unit?: string | null
        }
        Update: {
          as_of?: string | null
          category?: Database["public"]["Enums"]["feature_category_enum"]
          created_at?: string
          description?: string
          id?: string
          limit_key?: string | null
          limits?: Json | null
          listing_id?: string
          plan_tier_id?: string | null
          sort_order?: number | null
          source?: string
          source_page?: string | null
          source_url?: string | null
          tsv?: never
          value?: number | null
          value_unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_deposit_account_features_limit_key_fkey"
            columns: ["limit_key"]
            isOneToOne: false
            referencedRelation: "limit_key_vocab"
            referencedColumns: ["slug"]
          },
          {
            foreignKeyName: "business_deposit_account_features_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "business_deposit_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_deposit_account_features_plan_tier_id_fkey"
            columns: ["plan_tier_id"]
            isOneToOne: false
            referencedRelation: "business_deposit_plan_tiers"
            referencedColumns: ["id"]
          },
        ]
      }
      business_deposit_account_target_segments: {
        Row: {
          category: Database["public"]["Enums"]["target_segment_category_enum"]
          created_at: string
          id: string
          listing_id: string
          segment: Database["public"]["Enums"]["target_segment_enum"]
        }
        ComputedFields: never
        Insert: {
          category: Database["public"]["Enums"]["target_segment_category_enum"]
          created_at?: string
          id?: string
          listing_id: string
          segment: Database["public"]["Enums"]["target_segment_enum"]
        }
        Update: {
          category?: Database["public"]["Enums"]["target_segment_category_enum"]
          created_at?: string
          id?: string
          listing_id?: string
          segment?: Database["public"]["Enums"]["target_segment_enum"]
        }
        Relationships: [
          {
            foreignKeyName: "business_deposit_account_target_segments_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "business_deposit_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      business_deposit_accounts: {
        Row: {
          affiliate_disclosure: string | null
          agent_matching_paused: boolean
          application_method:
            | Database["public"]["Enums"]["app_method_enum"]
            | null
          application_url: string
          available_states: string[]
          country: string
          created_at: string
          currency: string
          custom_fields: Json | null
          deposit_insurance_extended: boolean
          deposit_insurance_extended_limit: number | null
          deposit_insurance_limit: number
          effective_date: string | null
          entity_types_accepted: Database["public"]["Enums"]["entity_type_enum"][]
          expiry_date: string | null
          id: string
          institution_id: string
          insurance_type: Database["public"]["Enums"]["insurance_type_enum"]
          is_affiliate_tracked: boolean
          is_verified: boolean
          last_modified: string
          last_verified: string | null
          listing_slug: string
          listing_status: Database["public"]["Enums"]["listing_status_enum"]
          minimum_annual_revenue: number | null
          minimum_balance_to_waive_fee: number | null
          minimum_opening_deposit: number
          monthly_fee: number
          monthly_fee_waiver_condition: string | null
          multiple_accounts_allowed: boolean
          product_disclosure_overview_url: string | null
          product_name: string
          product_type: Database["public"]["Enums"]["deposit_product_type_enum"]
          scheduled_publish_at: string | null
          schema_version: string
          staleness_flag: boolean
          time_in_business_required_months: number | null
          tracker_url: string | null
          us_based_business_required: boolean
          verification_source: string | null
        }
        ComputedFields: never
        Insert: {
          affiliate_disclosure?: string | null
          agent_matching_paused?: boolean
          application_method?:
            | Database["public"]["Enums"]["app_method_enum"]
            | null
          application_url: string
          available_states?: string[]
          country?: string
          created_at?: string
          currency?: string
          custom_fields?: Json | null
          deposit_insurance_extended?: boolean
          deposit_insurance_extended_limit?: number | null
          deposit_insurance_limit?: number
          effective_date?: string | null
          entity_types_accepted: Database["public"]["Enums"]["entity_type_enum"][]
          expiry_date?: string | null
          id?: string
          institution_id: string
          insurance_type: Database["public"]["Enums"]["insurance_type_enum"]
          is_affiliate_tracked?: boolean
          is_verified?: boolean
          last_modified?: string
          last_verified?: string | null
          listing_slug: string
          listing_status?: Database["public"]["Enums"]["listing_status_enum"]
          minimum_annual_revenue?: number | null
          minimum_balance_to_waive_fee?: number | null
          minimum_opening_deposit?: number
          monthly_fee?: number
          monthly_fee_waiver_condition?: string | null
          multiple_accounts_allowed?: boolean
          product_disclosure_overview_url?: string | null
          product_name: string
          product_type: Database["public"]["Enums"]["deposit_product_type_enum"]
          scheduled_publish_at?: string | null
          schema_version?: string
          staleness_flag?: boolean
          time_in_business_required_months?: number | null
          tracker_url?: string | null
          us_based_business_required?: boolean
          verification_source?: string | null
        }
        Update: {
          affiliate_disclosure?: string | null
          agent_matching_paused?: boolean
          application_method?:
            | Database["public"]["Enums"]["app_method_enum"]
            | null
          application_url?: string
          available_states?: string[]
          country?: string
          created_at?: string
          currency?: string
          custom_fields?: Json | null
          deposit_insurance_extended?: boolean
          deposit_insurance_extended_limit?: number | null
          deposit_insurance_limit?: number
          effective_date?: string | null
          entity_types_accepted?: Database["public"]["Enums"]["entity_type_enum"][]
          expiry_date?: string | null
          id?: string
          institution_id?: string
          insurance_type?: Database["public"]["Enums"]["insurance_type_enum"]
          is_affiliate_tracked?: boolean
          is_verified?: boolean
          last_modified?: string
          last_verified?: string | null
          listing_slug?: string
          listing_status?: Database["public"]["Enums"]["listing_status_enum"]
          minimum_annual_revenue?: number | null
          minimum_balance_to_waive_fee?: number | null
          minimum_opening_deposit?: number
          monthly_fee?: number
          monthly_fee_waiver_condition?: string | null
          multiple_accounts_allowed?: boolean
          product_disclosure_overview_url?: string | null
          product_name?: string
          product_type?: Database["public"]["Enums"]["deposit_product_type_enum"]
          scheduled_publish_at?: string | null
          schema_version?: string
          staleness_flag?: boolean
          time_in_business_required_months?: number | null
          tracker_url?: string | null
          us_based_business_required?: boolean
          verification_source?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_deposit_accounts_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
        ]
      }
      business_deposit_feature_integrations: {
        Row: {
          connection_method: string | null
          feature_id: string
          integration_slug: string
          note: string | null
        }
        ComputedFields: never
        Insert: {
          connection_method?: string | null
          feature_id: string
          integration_slug: string
          note?: string | null
        }
        Update: {
          connection_method?: string | null
          feature_id?: string
          integration_slug?: string
          note?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_deposit_feature_integrations_feature_id_fkey"
            columns: ["feature_id"]
            isOneToOne: false
            referencedRelation: "business_deposit_account_features"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_deposit_feature_integrations_integration_slug_fkey"
            columns: ["integration_slug"]
            isOneToOne: false
            referencedRelation: "integration_vocab"
            referencedColumns: ["slug"]
          },
        ]
      }
      business_deposit_fees: {
        Row: {
          allowance_period: string | null
          amount: number | null
          amount_description: string | null
          amount_status:
            | Database["public"]["Enums"]["amount_status_enum"]
            | null
          as_of: string | null
          created_at: string
          description: string
          eligibility_criteria: string | null
          fee_max_amount: number | null
          fee_min_amount: number | null
          fee_type: Database["public"]["Enums"]["fee_type_enum"]
          fee_unit: Database["public"]["Enums"]["fee_unit_enum"] | null
          free_allowance_amount: number | null
          free_allowance_unit: string | null
          id: string
          listing_id: string
          plan_tier_id: string | null
          source_url: string | null
          tiers: Json | null
          tsv: unknown
          waivable: boolean
          waiver_condition: string | null
        }
        ComputedFields: never
        Insert: {
          allowance_period?: string | null
          amount?: number | null
          amount_description?: string | null
          amount_status?:
            | Database["public"]["Enums"]["amount_status_enum"]
            | null
          as_of?: string | null
          created_at?: string
          description: string
          eligibility_criteria?: string | null
          fee_max_amount?: number | null
          fee_min_amount?: number | null
          fee_type: Database["public"]["Enums"]["fee_type_enum"]
          fee_unit?: Database["public"]["Enums"]["fee_unit_enum"] | null
          free_allowance_amount?: number | null
          free_allowance_unit?: string | null
          id?: string
          listing_id: string
          plan_tier_id?: string | null
          source_url?: string | null
          tiers?: Json | null
          tsv?: never
          waivable?: boolean
          waiver_condition?: string | null
        }
        Update: {
          allowance_period?: string | null
          amount?: number | null
          amount_description?: string | null
          amount_status?:
            | Database["public"]["Enums"]["amount_status_enum"]
            | null
          as_of?: string | null
          created_at?: string
          description?: string
          eligibility_criteria?: string | null
          fee_max_amount?: number | null
          fee_min_amount?: number | null
          fee_type?: Database["public"]["Enums"]["fee_type_enum"]
          fee_unit?: Database["public"]["Enums"]["fee_unit_enum"] | null
          free_allowance_amount?: number | null
          free_allowance_unit?: string | null
          id?: string
          listing_id?: string
          plan_tier_id?: string | null
          source_url?: string | null
          tiers?: Json | null
          tsv?: never
          waivable?: boolean
          waiver_condition?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_deposit_fees_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "business_deposit_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_deposit_fees_plan_tier_id_fkey"
            columns: ["plan_tier_id"]
            isOneToOne: false
            referencedRelation: "business_deposit_plan_tiers"
            referencedColumns: ["id"]
          },
        ]
      }
      business_deposit_plan_tiers: {
        Row: {
          created_at: string
          id: string
          is_default: boolean
          listing_id: string
          monthly_fee: number
          monthly_fee_waiver_condition: string | null
          plan_name: string
          sort_order: number
          source_url: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_default?: boolean
          listing_id: string
          monthly_fee?: number
          monthly_fee_waiver_condition?: string | null
          plan_name: string
          sort_order?: number
          source_url?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_default?: boolean
          listing_id?: string
          monthly_fee?: number
          monthly_fee_waiver_condition?: string | null
          plan_name?: string
          sort_order?: number
          source_url?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_deposit_plan_tiers_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "business_deposit_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      business_deposit_promotions: {
        Row: {
          bonus_amount: number
          condition_description: string
          created_at: string
          expiry_date: string | null
          id: string
          listing_id: string
          minimum_deposit: number | null
          promo_url: string | null
        }
        ComputedFields: never
        Insert: {
          bonus_amount: number
          condition_description: string
          created_at?: string
          expiry_date?: string | null
          id?: string
          listing_id: string
          minimum_deposit?: number | null
          promo_url?: string | null
        }
        Update: {
          bonus_amount?: number
          condition_description?: string
          created_at?: string
          expiry_date?: string | null
          id?: string
          listing_id?: string
          minimum_deposit?: number | null
          promo_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_deposit_promotions_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "business_deposit_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      business_deposit_rates: {
        Row: {
          apy: number
          as_of: string | null
          created_at: string
          earned_in: Database["public"]["Enums"]["rate_earned_in_enum"]
          id: string
          is_up_to: boolean
          listing_id: string
          max_balance: number | null
          min_balance: number | null
          plan_tier_id: string | null
          requirements: string | null
          sort_order: number | null
          source_url: string | null
        }
        ComputedFields: never
        Insert: {
          apy: number
          as_of?: string | null
          created_at?: string
          earned_in: Database["public"]["Enums"]["rate_earned_in_enum"]
          id?: string
          is_up_to?: boolean
          listing_id: string
          max_balance?: number | null
          min_balance?: number | null
          plan_tier_id?: string | null
          requirements?: string | null
          sort_order?: number | null
          source_url?: string | null
        }
        Update: {
          apy?: number
          as_of?: string | null
          created_at?: string
          earned_in?: Database["public"]["Enums"]["rate_earned_in_enum"]
          id?: string
          is_up_to?: boolean
          listing_id?: string
          max_balance?: number | null
          min_balance?: number | null
          plan_tier_id?: string | null
          requirements?: string | null
          sort_order?: number | null
          source_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_deposit_rates_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "business_deposit_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_deposit_rates_plan_tier_id_fkey"
            columns: ["plan_tier_id"]
            isOneToOne: false
            referencedRelation: "business_deposit_plan_tiers"
            referencedColumns: ["id"]
          },
        ]
      }
      business_savings_details: {
        Row: {
          apy: number
          apy_balance_variation: Database["public"]["Enums"]["apy_balance_variation_enum"]
          apy_effective_date: string | null
          apy_rate_variability: Database["public"]["Enums"]["apy_rate_variability_enum"]
          apy_tiers: Json | null
          compounding_frequency: Database["public"]["Enums"]["compounding_frequency_enum"]
          daily_withdrawal_limit: number | null
          debit_card_available: boolean
          linked_checking_required: boolean
          listing_id: string
          maximum_balance_for_apy: number | null
          minimum_balance_to_earn_apy: number
          mobile_check_deposit: boolean
          monthly_withdrawal_limit: number | null
          outgoing_wire_available: boolean
          outgoing_wire_fee: number | null
          promotional_apy: number | null
          promotional_apy_duration_days: number | null
          promotional_apy_expiry_date: string | null
          promotional_minimum_deposit: number | null
        }
        ComputedFields: never
        Insert: {
          apy: number
          apy_balance_variation?: Database["public"]["Enums"]["apy_balance_variation_enum"]
          apy_effective_date?: string | null
          apy_rate_variability?: Database["public"]["Enums"]["apy_rate_variability_enum"]
          apy_tiers?: Json | null
          compounding_frequency?: Database["public"]["Enums"]["compounding_frequency_enum"]
          daily_withdrawal_limit?: number | null
          debit_card_available?: boolean
          linked_checking_required?: boolean
          listing_id: string
          maximum_balance_for_apy?: number | null
          minimum_balance_to_earn_apy?: number
          mobile_check_deposit?: boolean
          monthly_withdrawal_limit?: number | null
          outgoing_wire_available?: boolean
          outgoing_wire_fee?: number | null
          promotional_apy?: number | null
          promotional_apy_duration_days?: number | null
          promotional_apy_expiry_date?: string | null
          promotional_minimum_deposit?: number | null
        }
        Update: {
          apy?: number
          apy_balance_variation?: Database["public"]["Enums"]["apy_balance_variation_enum"]
          apy_effective_date?: string | null
          apy_rate_variability?: Database["public"]["Enums"]["apy_rate_variability_enum"]
          apy_tiers?: Json | null
          compounding_frequency?: Database["public"]["Enums"]["compounding_frequency_enum"]
          daily_withdrawal_limit?: number | null
          debit_card_available?: boolean
          linked_checking_required?: boolean
          listing_id?: string
          maximum_balance_for_apy?: number | null
          minimum_balance_to_earn_apy?: number
          mobile_check_deposit?: boolean
          monthly_withdrawal_limit?: number | null
          outgoing_wire_available?: boolean
          outgoing_wire_fee?: number | null
          promotional_apy?: number | null
          promotional_apy_duration_days?: number | null
          promotional_apy_expiry_date?: string | null
          promotional_minimum_deposit?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "business_savings_details_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: true
            referencedRelation: "business_deposit_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      developer_api_tokens: {
        Row: {
          created_at: string
          developer_id: string
          id: string
          revoked_at: string | null
          token_hash: string
          token_name: string
          token_prefix: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          developer_id: string
          id?: string
          revoked_at?: string | null
          token_hash: string
          token_name: string
          token_prefix: string
        }
        Update: {
          created_at?: string
          developer_id?: string
          id?: string
          revoked_at?: string | null
          token_hash?: string
          token_name?: string
          token_prefix?: string
        }
        Relationships: [
          {
            foreignKeyName: "developer_api_tokens_developer_id_fkey"
            columns: ["developer_id"]
            isOneToOne: false
            referencedRelation: "developer_users"
            referencedColumns: ["id"]
          },
        ]
      }
      developer_users: {
        Row: {
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      fact_checks: {
        Row: {
          decided_at: string | null
          decided_by: string | null
          decision: string | null
          decision_fingerprint: string | null
          decision_note: string | null
          entity: string
          entity_id: string
          first_checked_at: string
          found_value: string | null
          id: string
          last_checked_at: string
          last_confirmed_at: string | null
          last_run_id: string | null
          listing_id: string
          quote: string | null
          slot: string
          source_sha256: string | null
          source_snapshot_id: string | null
          source_url: string | null
          state: string
          stored_value: string | null
        }
        ComputedFields: never
        Insert: {
          decided_at?: string | null
          decided_by?: string | null
          decision?: string | null
          decision_fingerprint?: string | null
          decision_note?: string | null
          entity: string
          entity_id: string
          first_checked_at?: string
          found_value?: string | null
          id?: string
          last_checked_at?: string
          last_confirmed_at?: string | null
          last_run_id?: string | null
          listing_id: string
          quote?: string | null
          slot: string
          source_sha256?: string | null
          source_snapshot_id?: string | null
          source_url?: string | null
          state: string
          stored_value?: string | null
        }
        Update: {
          decided_at?: string | null
          decided_by?: string | null
          decision?: string | null
          decision_fingerprint?: string | null
          decision_note?: string | null
          entity?: string
          entity_id?: string
          first_checked_at?: string
          found_value?: string | null
          id?: string
          last_checked_at?: string
          last_confirmed_at?: string | null
          last_run_id?: string | null
          listing_id?: string
          quote?: string | null
          slot?: string
          source_sha256?: string | null
          source_snapshot_id?: string | null
          source_url?: string | null
          state?: string
          stored_value?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fact_checks_last_run_id_fkey"
            columns: ["last_run_id"]
            isOneToOne: false
            referencedRelation: "verifier_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fact_checks_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "business_deposit_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fact_checks_source_snapshot_id_fkey"
            columns: ["source_snapshot_id"]
            isOneToOne: false
            referencedRelation: "source_snapshots"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_watches: {
        Row: {
          baseline: NonNullable<Json>
          created_at: string
          fee_id: string | null
          fee_type: string
          hit_snippet: string | null
          hit_source_id: string | null
          id: string
          last_checked_at: string | null
          listing_id: string
          status: string
          text_version: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          baseline?: NonNullable<Json>
          created_at?: string
          fee_id?: string | null
          fee_type: string
          hit_snippet?: string | null
          hit_source_id?: string | null
          id?: string
          last_checked_at?: string | null
          listing_id: string
          status?: string
          text_version?: number | null
          updated_at?: string
        }
        Update: {
          baseline?: NonNullable<Json>
          created_at?: string
          fee_id?: string | null
          fee_type?: string
          hit_snippet?: string | null
          hit_source_id?: string | null
          id?: string
          last_checked_at?: string | null
          listing_id?: string
          status?: string
          text_version?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fee_watches_fee_id_fkey"
            columns: ["fee_id"]
            isOneToOne: false
            referencedRelation: "business_deposit_fees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_watches_hit_source_id_fkey"
            columns: ["hit_source_id"]
            isOneToOne: false
            referencedRelation: "listing_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_watches_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "business_deposit_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      go_clicks: {
        Row: {
          attributed_channel:
            | Database["public"]["Enums"]["attribution_channel_enum"]
            | null
          attributed_source: string | null
          attribution_method: string | null
          bot_reasons: string[]
          click_id: string | null
          click_id_type: string | null
          clicked_at: string
          country: string | null
          destination_url: string | null
          id: string
          is_suspected_bot: boolean
          listing_id: string | null
          mcp_request_id: string | null
          product_source: string | null
          query_params: Json | null
          query_string: string | null
          referrer: string | null
          request_meta: Json | null
          slug: string
          src: string | null
          traffic_source: Database["public"]["Enums"]["traffic_source_enum"]
          user_agent: string | null
          utm_campaign: string | null
          utm_content: string | null
          utm_medium: string | null
          utm_source: string | null
          utm_term: string | null
        }
        ComputedFields: never
        Insert: {
          attributed_channel?:
            | Database["public"]["Enums"]["attribution_channel_enum"]
            | null
          attributed_source?: string | null
          attribution_method?: string | null
          bot_reasons?: string[]
          click_id?: string | null
          click_id_type?: string | null
          clicked_at?: string
          country?: string | null
          destination_url?: string | null
          id?: string
          is_suspected_bot?: boolean
          listing_id?: string | null
          mcp_request_id?: string | null
          product_source?: string | null
          query_params?: Json | null
          query_string?: string | null
          referrer?: string | null
          request_meta?: Json | null
          slug: string
          src?: never
          traffic_source: Database["public"]["Enums"]["traffic_source_enum"]
          user_agent?: string | null
          utm_campaign?: never
          utm_content?: never
          utm_medium?: never
          utm_source?: never
          utm_term?: never
        }
        Update: {
          attributed_channel?:
            | Database["public"]["Enums"]["attribution_channel_enum"]
            | null
          attributed_source?: string | null
          attribution_method?: string | null
          bot_reasons?: string[]
          click_id?: string | null
          click_id_type?: string | null
          clicked_at?: string
          country?: string | null
          destination_url?: string | null
          id?: string
          is_suspected_bot?: boolean
          listing_id?: string | null
          mcp_request_id?: string | null
          product_source?: string | null
          query_params?: Json | null
          query_string?: string | null
          referrer?: string | null
          request_meta?: Json | null
          slug?: string
          src?: never
          traffic_source?: Database["public"]["Enums"]["traffic_source_enum"]
          user_agent?: string | null
          utm_campaign?: never
          utm_content?: never
          utm_medium?: never
          utm_source?: never
          utm_term?: never
        }
        Relationships: []
      }
      institution_subscriptions: {
        Row: {
          created_at: string
          current_period_end: string | null
          current_period_start: string | null
          id: string
          institution_id: string
          status: string
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          id?: string
          institution_id: string
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          id?: string
          institution_id?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "institution_subscriptions_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: true
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
        ]
      }
      institution_users: {
        Row: {
          created_at: string
          id: string
          institution_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          institution_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          institution_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "institution_users_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
        ]
      }
      institutions: {
        Row: {
          created_at: string
          display_name: string | null
          id: string
          institution_type: Database["public"]["Enums"]["institution_type_enum"]
          is_active: boolean
          logo_url: string | null
          membership_eligibility: string | null
          name: string
          support_email: string | null
          updated_at: string
          website_url: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          id?: string
          institution_type: Database["public"]["Enums"]["institution_type_enum"]
          is_active?: boolean
          logo_url?: string | null
          membership_eligibility?: string | null
          name: string
          support_email?: string | null
          updated_at?: string
          website_url?: string | null
        }
        Update: {
          created_at?: string
          display_name?: string | null
          id?: string
          institution_type?: Database["public"]["Enums"]["institution_type_enum"]
          is_active?: boolean
          logo_url?: string | null
          membership_eligibility?: string | null
          name?: string
          support_email?: string | null
          updated_at?: string
          website_url?: string | null
        }
        Relationships: []
      }
      integration_vocab: {
        Row: {
          aliases: string[]
          kind: string
          label: string
          slug: string
        }
        ComputedFields: never
        Insert: {
          aliases?: string[]
          kind: string
          label: string
          slug: string
        }
        Update: {
          aliases?: string[]
          kind?: string
          label?: string
          slug?: string
        }
        Relationships: []
      }
      limit_key_vocab: {
        Row: {
          description: string | null
          label: string
          slug: string
          unit: string
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          label: string
          slug: string
          unit: string
        }
        Update: {
          description?: string | null
          label?: string
          slug?: string
          unit?: string
        }
        Relationships: []
      }
      listing_audits: {
        Row: {
          action: string
          actor_email: string
          actor_id: string
          after_values: Json | null
          before_values: Json | null
          created_at: string
          id: string
          institution_id: string
          listing_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email: string
          actor_id: string
          after_values?: Json | null
          before_values?: Json | null
          created_at?: string
          id?: string
          institution_id: string
          listing_id: string
        }
        Update: {
          action?: string
          actor_email?: string
          actor_id?: string
          after_values?: Json | null
          before_values?: Json | null
          created_at?: string
          id?: string
          institution_id?: string
          listing_id?: string
        }
        Relationships: []
      }
      listing_sources: {
        Row: {
          browser_recipe: Json | null
          created_at: string
          fetch_mode: string
          format: string
          found_on_url: string | null
          freshness_strategy: string | null
          id: string
          is_active: boolean
          last_manual_check_at: string | null
          link_text: string | null
          listing_id: string
          source_type: Database["public"]["Enums"]["verification_source_type"]
          url: string
        }
        ComputedFields: never
        Insert: {
          browser_recipe?: Json | null
          created_at?: string
          fetch_mode?: string
          format?: string
          found_on_url?: string | null
          freshness_strategy?: string | null
          id?: string
          is_active?: boolean
          last_manual_check_at?: string | null
          link_text?: string | null
          listing_id: string
          source_type: Database["public"]["Enums"]["verification_source_type"]
          url: string
        }
        Update: {
          browser_recipe?: Json | null
          created_at?: string
          fetch_mode?: string
          format?: string
          found_on_url?: string | null
          freshness_strategy?: string | null
          id?: string
          is_active?: boolean
          last_manual_check_at?: string | null
          link_text?: string | null
          listing_id?: string
          source_type?: Database["public"]["Enums"]["verification_source_type"]
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "listing_sources_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "business_deposit_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_cd_details: {
        Row: {
          apy: number
          apy_rate_variability: Database["public"]["Enums"]["apy_rate_variability_enum"]
          auto_renew: boolean
          compounding_frequency: Database["public"]["Enums"]["compounding_frequency_enum"]
          early_withdrawal_penalty_days: number | null
          listing_id: string
          maturity_date: string | null
          minimum_balance_to_earn_apy: number
          term_months: number
        }
        ComputedFields: never
        Insert: {
          apy: number
          apy_rate_variability?: Database["public"]["Enums"]["apy_rate_variability_enum"]
          auto_renew?: boolean
          compounding_frequency?: Database["public"]["Enums"]["compounding_frequency_enum"]
          early_withdrawal_penalty_days?: number | null
          listing_id: string
          maturity_date?: string | null
          minimum_balance_to_earn_apy?: number
          term_months: number
        }
        Update: {
          apy?: number
          apy_rate_variability?: Database["public"]["Enums"]["apy_rate_variability_enum"]
          auto_renew?: boolean
          compounding_frequency?: Database["public"]["Enums"]["compounding_frequency_enum"]
          early_withdrawal_penalty_days?: number | null
          listing_id?: string
          maturity_date?: string | null
          minimum_balance_to_earn_apy?: number
          term_months?: number
        }
        Relationships: [
          {
            foreignKeyName: "personal_cd_details_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: true
            referencedRelation: "personal_deposit_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_checking_details: {
        Row: {
          apy: number | null
          atm_fee_reimbursement: boolean
          atm_fee_reimbursement_limit: number | null
          bill_pay_available: boolean
          check_writing_available: boolean
          compounding_frequency:
            | Database["public"]["Enums"]["compounding_frequency_enum"]
            | null
          free_transactions_per_month: number | null
          interest_bearing: boolean
          listing_id: string
          minimum_balance_to_earn_apy: number | null
          overdraft_line_of_credit_available: boolean
          overdraft_protection_available: boolean
          per_transaction_fee_after_limit: number | null
          remote_deposit_capture: boolean
        }
        ComputedFields: never
        Insert: {
          apy?: number | null
          atm_fee_reimbursement?: boolean
          atm_fee_reimbursement_limit?: number | null
          bill_pay_available?: boolean
          check_writing_available?: boolean
          compounding_frequency?:
            | Database["public"]["Enums"]["compounding_frequency_enum"]
            | null
          free_transactions_per_month?: number | null
          interest_bearing?: boolean
          listing_id: string
          minimum_balance_to_earn_apy?: number | null
          overdraft_line_of_credit_available?: boolean
          overdraft_protection_available?: boolean
          per_transaction_fee_after_limit?: number | null
          remote_deposit_capture?: boolean
        }
        Update: {
          apy?: number | null
          atm_fee_reimbursement?: boolean
          atm_fee_reimbursement_limit?: number | null
          bill_pay_available?: boolean
          check_writing_available?: boolean
          compounding_frequency?:
            | Database["public"]["Enums"]["compounding_frequency_enum"]
            | null
          free_transactions_per_month?: number | null
          interest_bearing?: boolean
          listing_id?: string
          minimum_balance_to_earn_apy?: number | null
          overdraft_line_of_credit_available?: boolean
          overdraft_protection_available?: boolean
          per_transaction_fee_after_limit?: number | null
          remote_deposit_capture?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "personal_checking_details_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: true
            referencedRelation: "personal_deposit_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_deposit_accounts: {
        Row: {
          affiliate_disclosure: string | null
          agent_matching_paused: boolean
          application_method:
            | Database["public"]["Enums"]["app_method_enum"]
            | null
          application_url: string
          available_states: string[]
          country: string
          created_at: string
          currency: string
          custom_fields: Json | null
          debit_card_available: boolean
          deposit_insurance_extended: boolean
          deposit_insurance_extended_limit: number | null
          deposit_insurance_limit: number
          effective_date: string | null
          expiry_date: string | null
          id: string
          institution_id: string
          institution_type: Database["public"]["Enums"]["institution_type_enum"]
          insurance_type: Database["public"]["Enums"]["insurance_type_enum"]
          is_affiliate_tracked: boolean
          is_verified: boolean
          joint_account_available: boolean
          last_modified: string
          last_verified: string | null
          listing_status: Database["public"]["Enums"]["listing_status_enum"]
          membership_eligibility: string | null
          membership_required: boolean
          minimum_opening_deposit: number
          mobile_check_deposit: boolean
          monthly_fee: number
          monthly_fee_waiver_condition: string | null
          multiple_accounts_allowed: boolean
          new_customer_only: boolean
          product_disclosure_overview_url: string | null
          product_name: string
          product_type: Database["public"]["Enums"]["deposit_product_type_enum"]
          relationship_rate: boolean
          relationship_rate_description: string | null
          scheduled_publish_at: string | null
          schema_version: string
          staleness_flag: boolean
          tracker_url: string | null
          verification_source: string | null
          welcome_bonus_amount: number | null
          welcome_bonus_condition: string | null
          welcome_bonus_expiry_date: string | null
        }
        ComputedFields: never
        Insert: {
          affiliate_disclosure?: string | null
          agent_matching_paused?: boolean
          application_method?:
            | Database["public"]["Enums"]["app_method_enum"]
            | null
          application_url: string
          available_states?: string[]
          country?: string
          created_at?: string
          currency?: string
          custom_fields?: Json | null
          debit_card_available?: boolean
          deposit_insurance_extended?: boolean
          deposit_insurance_extended_limit?: number | null
          deposit_insurance_limit?: number
          effective_date?: string | null
          expiry_date?: string | null
          id?: string
          institution_id: string
          institution_type: Database["public"]["Enums"]["institution_type_enum"]
          insurance_type: Database["public"]["Enums"]["insurance_type_enum"]
          is_affiliate_tracked?: boolean
          is_verified?: boolean
          joint_account_available?: boolean
          last_modified?: string
          last_verified?: string | null
          listing_status?: Database["public"]["Enums"]["listing_status_enum"]
          membership_eligibility?: string | null
          membership_required?: boolean
          minimum_opening_deposit?: number
          mobile_check_deposit?: boolean
          monthly_fee?: number
          monthly_fee_waiver_condition?: string | null
          multiple_accounts_allowed?: boolean
          new_customer_only?: boolean
          product_disclosure_overview_url?: string | null
          product_name: string
          product_type: Database["public"]["Enums"]["deposit_product_type_enum"]
          relationship_rate?: boolean
          relationship_rate_description?: string | null
          scheduled_publish_at?: string | null
          schema_version?: string
          staleness_flag?: boolean
          tracker_url?: string | null
          verification_source?: string | null
          welcome_bonus_amount?: number | null
          welcome_bonus_condition?: string | null
          welcome_bonus_expiry_date?: string | null
        }
        Update: {
          affiliate_disclosure?: string | null
          agent_matching_paused?: boolean
          application_method?:
            | Database["public"]["Enums"]["app_method_enum"]
            | null
          application_url?: string
          available_states?: string[]
          country?: string
          created_at?: string
          currency?: string
          custom_fields?: Json | null
          debit_card_available?: boolean
          deposit_insurance_extended?: boolean
          deposit_insurance_extended_limit?: number | null
          deposit_insurance_limit?: number
          effective_date?: string | null
          expiry_date?: string | null
          id?: string
          institution_id?: string
          institution_type?: Database["public"]["Enums"]["institution_type_enum"]
          insurance_type?: Database["public"]["Enums"]["insurance_type_enum"]
          is_affiliate_tracked?: boolean
          is_verified?: boolean
          joint_account_available?: boolean
          last_modified?: string
          last_verified?: string | null
          listing_status?: Database["public"]["Enums"]["listing_status_enum"]
          membership_eligibility?: string | null
          membership_required?: boolean
          minimum_opening_deposit?: number
          mobile_check_deposit?: boolean
          monthly_fee?: number
          monthly_fee_waiver_condition?: string | null
          multiple_accounts_allowed?: boolean
          new_customer_only?: boolean
          product_disclosure_overview_url?: string | null
          product_name?: string
          product_type?: Database["public"]["Enums"]["deposit_product_type_enum"]
          relationship_rate?: boolean
          relationship_rate_description?: string | null
          scheduled_publish_at?: string | null
          schema_version?: string
          staleness_flag?: boolean
          tracker_url?: string | null
          verification_source?: string | null
          welcome_bonus_amount?: number | null
          welcome_bonus_condition?: string | null
          welcome_bonus_expiry_date?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "personal_deposit_accounts_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_deposit_fees: {
        Row: {
          amount: number | null
          amount_description: string | null
          created_at: string
          description: string
          eligibility_criteria: string | null
          fee_type: Database["public"]["Enums"]["fee_type_enum"]
          id: string
          listing_id: string
          waivable: boolean
          waiver_condition: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          amount_description?: string | null
          created_at?: string
          description: string
          eligibility_criteria?: string | null
          fee_type: Database["public"]["Enums"]["fee_type_enum"]
          id?: string
          listing_id: string
          waivable?: boolean
          waiver_condition?: string | null
        }
        Update: {
          amount?: number | null
          amount_description?: string | null
          created_at?: string
          description?: string
          eligibility_criteria?: string | null
          fee_type?: Database["public"]["Enums"]["fee_type_enum"]
          id?: string
          listing_id?: string
          waivable?: boolean
          waiver_condition?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "personal_deposit_fees_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "personal_deposit_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_savings_details: {
        Row: {
          apy: number
          apy_balance_variation: Database["public"]["Enums"]["apy_balance_variation_enum"]
          apy_effective_date: string | null
          apy_rate_variability: Database["public"]["Enums"]["apy_rate_variability_enum"]
          apy_tiers: Json | null
          compounding_frequency: Database["public"]["Enums"]["compounding_frequency_enum"]
          daily_withdrawal_limit: number | null
          linked_checking_required: boolean
          listing_id: string
          maximum_balance_for_apy: number | null
          minimum_balance_to_earn_apy: number
          monthly_withdrawal_limit: number | null
          outgoing_wire_available: boolean
          outgoing_wire_fee: number | null
          promotional_apy: number | null
          promotional_apy_duration_days: number | null
          promotional_apy_expiry_date: string | null
          promotional_minimum_deposit: number | null
        }
        ComputedFields: never
        Insert: {
          apy: number
          apy_balance_variation?: Database["public"]["Enums"]["apy_balance_variation_enum"]
          apy_effective_date?: string | null
          apy_rate_variability?: Database["public"]["Enums"]["apy_rate_variability_enum"]
          apy_tiers?: Json | null
          compounding_frequency?: Database["public"]["Enums"]["compounding_frequency_enum"]
          daily_withdrawal_limit?: number | null
          linked_checking_required?: boolean
          listing_id: string
          maximum_balance_for_apy?: number | null
          minimum_balance_to_earn_apy?: number
          monthly_withdrawal_limit?: number | null
          outgoing_wire_available?: boolean
          outgoing_wire_fee?: number | null
          promotional_apy?: number | null
          promotional_apy_duration_days?: number | null
          promotional_apy_expiry_date?: string | null
          promotional_minimum_deposit?: number | null
        }
        Update: {
          apy?: number
          apy_balance_variation?: Database["public"]["Enums"]["apy_balance_variation_enum"]
          apy_effective_date?: string | null
          apy_rate_variability?: Database["public"]["Enums"]["apy_rate_variability_enum"]
          apy_tiers?: Json | null
          compounding_frequency?: Database["public"]["Enums"]["compounding_frequency_enum"]
          daily_withdrawal_limit?: number | null
          linked_checking_required?: boolean
          listing_id?: string
          maximum_balance_for_apy?: number | null
          minimum_balance_to_earn_apy?: number
          monthly_withdrawal_limit?: number | null
          outgoing_wire_available?: boolean
          outgoing_wire_fee?: number | null
          promotional_apy?: number | null
          promotional_apy_duration_days?: number | null
          promotional_apy_expiry_date?: string | null
          promotional_minimum_deposit?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "personal_savings_details_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: true
            referencedRelation: "personal_deposit_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      query_events: {
        Row: {
          channel: string
          chat_conversation_id: string | null
          created_at: string
          developer_id: string | null
          error_message: string | null
          fields: string[] | null
          offset: number | null
          profile: string | null
          query_filters: Json | null
          request_id: string
          result_count: number | null
          session_id: string | null
          status: Database["public"]["Enums"]["query_event_status_enum"]
          tool_name: string
          total_matches: number | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          channel?: string
          chat_conversation_id?: string | null
          created_at?: string
          developer_id?: string | null
          error_message?: string | null
          fields?: string[] | null
          offset?: number | null
          profile?: string | null
          query_filters?: Json | null
          request_id: string
          result_count?: number | null
          session_id?: string | null
          status: Database["public"]["Enums"]["query_event_status_enum"]
          tool_name: string
          total_matches?: number | null
          user_agent?: string | null
        }
        Update: {
          channel?: string
          chat_conversation_id?: string | null
          created_at?: string
          developer_id?: string | null
          error_message?: string | null
          fields?: string[] | null
          offset?: number | null
          profile?: string | null
          query_filters?: Json | null
          request_id?: string
          result_count?: number | null
          session_id?: string | null
          status?: Database["public"]["Enums"]["query_event_status_enum"]
          tool_name?: string
          total_matches?: number | null
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "query_events_developer_id_fkey"
            columns: ["developer_id"]
            isOneToOne: false
            referencedRelation: "developer_users"
            referencedColumns: ["id"]
          },
        ]
      }
      query_match_events: {
        Row: {
          id: string
          institution_id: string | null
          listing_id: string
          listing_slug: string | null
          request_id: string
          result_rank: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          institution_id?: string | null
          listing_id: string
          listing_slug?: string | null
          request_id: string
          result_rank: number
        }
        Update: {
          id?: string
          institution_id?: string | null
          listing_id?: string
          listing_slug?: string | null
          request_id?: string
          result_rank?: number
        }
        Relationships: [
          {
            foreignKeyName: "query_match_events_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "query_match_events_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "query_events"
            referencedColumns: ["request_id"]
          },
        ]
      }
      request_events: {
        Row: {
          as_org: string | null
          asn: number | null
          auth: string | null
          channel: string
          client_name: string | null
          client_version: string | null
          country: string | null
          created_at: string
          http_method: string
          id: string
          path: string
          protocol_version: string | null
          request_id: string | null
          rpc_error_code: number | null
          rpc_method: string | null
          session_id: string | null
          status: number
          tool_name: string | null
          user_agent: string | null
          verified_bot_category: string | null
        }
        ComputedFields: never
        Insert: {
          as_org?: string | null
          asn?: number | null
          auth?: string | null
          channel: string
          client_name?: string | null
          client_version?: string | null
          country?: string | null
          created_at?: string
          http_method: string
          id?: string
          path: string
          protocol_version?: string | null
          request_id?: string | null
          rpc_error_code?: number | null
          rpc_method?: string | null
          session_id?: string | null
          status: number
          tool_name?: string | null
          user_agent?: string | null
          verified_bot_category?: string | null
        }
        Update: {
          as_org?: string | null
          asn?: number | null
          auth?: string | null
          channel?: string
          client_name?: string | null
          client_version?: string | null
          country?: string | null
          created_at?: string
          http_method?: string
          id?: string
          path?: string
          protocol_version?: string | null
          request_id?: string | null
          rpc_error_code?: number | null
          rpc_method?: string | null
          session_id?: string | null
          status?: number
          tool_name?: string | null
          user_agent?: string | null
          verified_bot_category?: string | null
        }
        Relationships: []
      }
      source_snapshots: {
        Row: {
          changed: boolean | null
          content_type: string | null
          error: string | null
          etag: string | null
          fetched_at: string
          final_url: string | null
          http_status: number | null
          id: string
          last_modified_hdr: string | null
          normalized_sha256: string | null
          raw_path: string | null
          raw_sha256: string | null
          source_id: string
          storage_path: string | null
          verifier_run_id: string
        }
        ComputedFields: never
        Insert: {
          changed?: boolean | null
          content_type?: string | null
          error?: string | null
          etag?: string | null
          fetched_at?: string
          final_url?: string | null
          http_status?: number | null
          id?: string
          last_modified_hdr?: string | null
          normalized_sha256?: string | null
          raw_path?: string | null
          raw_sha256?: string | null
          source_id: string
          storage_path?: string | null
          verifier_run_id: string
        }
        Update: {
          changed?: boolean | null
          content_type?: string | null
          error?: string | null
          etag?: string | null
          fetched_at?: string
          final_url?: string | null
          http_status?: number | null
          id?: string
          last_modified_hdr?: string | null
          normalized_sha256?: string | null
          raw_path?: string | null
          raw_sha256?: string | null
          source_id?: string
          storage_path?: string | null
          verifier_run_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "source_snapshots_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "listing_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "source_snapshots_verifier_run_id_fkey"
            columns: ["verifier_run_id"]
            isOneToOne: false
            referencedRelation: "verifier_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      value_proofs: {
        Row: {
          created_at: string
          entity: string
          entity_id: string
          expected: number
          field: string
          found: number | null
          id: string
          kind: string | null
          last_seen_at: string | null
          listing_id: string
          lost_runs: number
          quote: string | null
          snapshot_id: string | null
          source_id: string | null
          status: string
          table_col: string | null
          table_row: string | null
          text_version: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entity: string
          entity_id: string
          expected: number
          field: string
          found?: number | null
          id?: string
          kind?: string | null
          last_seen_at?: string | null
          listing_id: string
          lost_runs?: number
          quote?: string | null
          snapshot_id?: string | null
          source_id?: string | null
          status: string
          table_col?: string | null
          table_row?: string | null
          text_version?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          entity?: string
          entity_id?: string
          expected?: number
          field?: string
          found?: number | null
          id?: string
          kind?: string | null
          last_seen_at?: string | null
          listing_id?: string
          lost_runs?: number
          quote?: string | null
          snapshot_id?: string | null
          source_id?: string | null
          status?: string
          table_col?: string | null
          table_row?: string | null
          text_version?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "value_proofs_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "business_deposit_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "value_proofs_snapshot_id_fkey"
            columns: ["snapshot_id"]
            isOneToOne: false
            referencedRelation: "source_snapshots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "value_proofs_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "listing_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      verification_reviews: {
        Row: {
          before_values: Json | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          evidence: NonNullable<Json>
          fact_check_id: string | null
          fingerprint: string
          id: string
          kind: string
          listing_id: string
          proof_id: string | null
          proposed_call: Json | null
          reason: string
          resource: string | null
          row_id: string | null
          run_id: string | null
          state: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          before_values?: Json | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          evidence?: NonNullable<Json>
          fact_check_id?: string | null
          fingerprint: string
          id?: string
          kind: string
          listing_id: string
          proof_id?: string | null
          proposed_call?: Json | null
          reason: string
          resource?: string | null
          row_id?: string | null
          run_id?: string | null
          state?: string
          updated_at?: string
        }
        Update: {
          before_values?: Json | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          evidence?: NonNullable<Json>
          fact_check_id?: string | null
          fingerprint?: string
          id?: string
          kind?: string
          listing_id?: string
          proof_id?: string | null
          proposed_call?: Json | null
          reason?: string
          resource?: string | null
          row_id?: string | null
          run_id?: string | null
          state?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "verification_reviews_fact_check_id_fkey"
            columns: ["fact_check_id"]
            isOneToOne: false
            referencedRelation: "fact_checks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_reviews_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "business_deposit_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_reviews_proof_id_fkey"
            columns: ["proof_id"]
            isOneToOne: false
            referencedRelation: "value_proofs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_reviews_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "verifier_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      verifier_runs: {
        Row: {
          cache_read_tokens: number | null
          cache_write_tokens: number | null
          cost_usd: number | null
          counts: NonNullable<Json>
          error: string | null
          finished_at: string | null
          id: string
          input_tokens: number | null
          mode: string
          output_tokens: number | null
          started_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          cache_read_tokens?: number | null
          cache_write_tokens?: number | null
          cost_usd?: number | null
          counts?: NonNullable<Json>
          error?: string | null
          finished_at?: string | null
          id?: string
          input_tokens?: number | null
          mode: string
          output_tokens?: number | null
          started_at?: string
          status?: string
        }
        Update: {
          cache_read_tokens?: number | null
          cache_write_tokens?: number | null
          cost_usd?: number | null
          counts?: NonNullable<Json>
          error?: string | null
          finished_at?: string | null
          id?: string
          input_tokens?: number | null
          mode?: string
          output_tokens?: number | null
          started_at?: string
          status?: string
        }
        Relationships: []
      }
    }
    Views: {
      fee_consistency_issues: {
        Row: {
          fact_source: string | null
          fact_value: number | null
          flat_column: string | null
          flat_value: number | null
          listing_slug: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      go_clicks_attributed: {
        Row: {
          attributed_channel:
            | Database["public"]["Enums"]["attribution_channel_enum"]
            | null
          attributed_source: string | null
          attribution_method: string | null
          bot_reasons: string[] | null
          click_id: string | null
          click_id_type: string | null
          clicked_at: string | null
          country: string | null
          destination_url: string | null
          developer_id: string | null
          id: string | null
          is_suspected_bot: boolean | null
          listing_id: string | null
          mcp_request_id: string | null
          product_source: string | null
          query_params: Json | null
          query_string: string | null
          referrer: string | null
          request_meta: Json | null
          result_rank: number | null
          slug: string | null
          src: string | null
          tool_name: string | null
          traffic_source:
            | Database["public"]["Enums"]["traffic_source_enum"]
            | null
          user_agent: string | null
          utm_campaign: string | null
          utm_content: string | null
          utm_medium: string | null
          utm_source: string | null
          utm_term: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "query_events_developer_id_fkey"
            columns: ["developer_id"]
            isOneToOne: false
            referencedRelation: "developer_users"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      admin__columns: {
        Args: { p_exclude?: string[]; p_table: string }
        Returns: string[]
      }
      admin__insert_row: {
        Args: { p_allowed: string[]; p_payload: Json; p_table: string }
        Returns: Json
      }
      admin__resource_enum_columns: {
        Args: { p_resource: string }
        Returns: {
          col: string
          typ_name: string
          typ_ns: string
        }[]
      }
      admin__update_row: {
        Args: {
          p_allowed: string[]
          p_payload: Json
          p_table: string
          p_where: Json
        }
        Returns: Json
      }
      admin_add_enum_value: {
        Args: { p_field: string; p_resource: string; p_value: string }
        Returns: Json
      }
      admin_create_listing: {
        Args: {
          p_account: Json
          p_actor_id: string
          p_actor_label: string
          p_details: Json
          p_institution: Json
          p_institution_id: string
        }
        Returns: Json
      }
      admin_field_enums: { Args: { p_resource: string }; Returns: Json }
      admin_mutate: {
        Args: {
          p_actor_id: string
          p_actor_label: string
          p_expected?: Json
          p_listing_id: string
          p_op: string
          p_payload: Json
          p_row_id: string
          p_table: string
        }
        Returns: Json
      }
      admin_set_status: {
        Args: {
          p_actor_id: string
          p_actor_label: string
          p_listing_id: string
          p_status: string
        }
        Returns: Json
      }
      admin_update_details: {
        Args: {
          p_accounts: Json
          p_actor_id: string
          p_actor_label: string
          p_details: Json
          p_expected?: Json
          p_listing_id: string
        }
        Returns: Json
      }
      business_rates_derive: { Args: { p_listing: string }; Returns: undefined }
      fees_by_type: {
        Args: {
          p_fee_types: string[]
          p_max_rows_per_bank?: number
          p_plan?: string
          p_slugs?: string[]
        }
        Returns: Json
      }
      get_listing_sections: {
        Args: {
          p_feature_chars?: number
          p_full?: boolean
          p_max_features?: number
          p_query?: string
          p_sections?: string[]
          p_slugs: string[]
        }
        Returns: Json
      }
      list_business_checking: {
        Args: {
          p_fields?: string[]
          p_filters?: Json
          p_limit?: number
          p_offset?: number
        }
        Returns: Json
      }
      mcp_check_values: {
        Args: { p_label: string; p_valid: string[]; p_vals: string[] }
        Returns: string[]
      }
      mcp_checking_default_fields: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      mcp_checking_fields: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      mcp_checking_rows_json: {
        Args: {
          p_fields: string[]
          p_ids: string[]
          p_keep_explicit?: string[]
        }
        Returns: {
          listing_id: string
          obj: Json
        }[]
      }
      mcp_fee_json: {
        Args: {
          f: Omit<
            Database["public"]["Tables"]["business_deposit_fees"]["Row"],
            Database["public"]["Tables"]["business_deposit_fees"]["ComputedFields"]
          >
          p_plan: string
        }
        Returns: Json
      }
      mcp_jsonb_texts: {
        Args: { p_j: Json; p_label: string }
        Returns: string[]
      }
      mcp_limit_scopes: {
        Args: { p_listing: string }
        Returns: {
          as_of: string
          lim: Json
          plan_tier_id: string
          source_url: string
        }[]
      }
      mcp_plan_tiers_json: { Args: { p_listing: string }; Returns: Json }
      mcp_rates_json: {
        Args: { p_ids?: string[]; p_listing: string; p_with_source: boolean }
        Returns: Json
      }
      mcp_membership: { Args: { p_slug: string }; Returns: Json }
      mcp_resolve_integrations: {
        Args: { p_names: string[] }
        Returns: string[]
      }
      search_listing_facts: {
        Args: {
          p_max_banks?: number
          p_max_chars?: number
          p_per_bank?: number
          p_query: string
          p_slugs?: string[]
          p_topic?: string
        }
        Returns: Json
      }
    }
    Enums: {
      amount_status_enum: "set" | "free" | "not_published" | "not_offered"
      app_method_enum: "online" | "branch" | "phone"
      apy_balance_variation_enum: "none" | "tiered" | "blended" | "stepped"
      apy_rate_variability_enum: "fixed" | "variable"
      attribution_channel_enum:
        | "ai_chat"
        | "ai_fetch"
        | "ai_agent"
        | "search"
        | "social"
        | "paid"
        | "email"
        | "referral"
        | "internal"
        | "direct"
        | "unknown"
      compounding_frequency_enum: "daily" | "monthly" | "quarterly" | "annually"
      deposit_product_type_enum: "hysa" | "money_market" | "checking" | "cd"
      entity_type_enum:
        | "llc"
        | "s_corp"
        | "c_corp"
        | "sole_prop"
        | "partnership"
        | "nonprofit"
      feature_category_enum:
        | "payment_rails"
        | "cash_handling"
        | "cards_and_atm"
        | "online_banking"
        | "fraud_protection"
        | "account_management"
        | "platform_integrations"
        | "other"
        | "treasury_services"
        | "customer_service"
      fee_type_enum:
        | "monthly_maintenance"
        | "overdraft"
        | "non_sufficient_funds"
        | "account_opening"
        | "account_closing"
        | "minimum_balance"
        | "excess_transaction"
        | "atm_foreign"
        | "wire_domestic_outgoing"
        | "wire_domestic_incoming"
        | "wire_international_outgoing"
        | "wire_international_incoming"
        | "cash_deposit"
        | "paper_statement"
        | "dormancy"
        | "returned_item"
        | "stop_payment"
        | "card_replacement"
        | "foreign_transaction"
        | "other"
        | "transaction_fee"
        | "check_payment"
        | "same_day_ach"
        | "instant_transaction"
      fee_unit_enum:
        | "per_wire"
        | "per_100"
        | "monthly"
        | "percent"
        | "per_transaction"
        | "per_item"
        | "per_check"
        | "flat"
        | "per_hour"
      institution_type_enum:
        | "national_bank"
        | "regional_bank"
        | "community_bank"
        | "credit_union"
        | "neobank"
        | "fintech"
      insurance_type_enum: "fdic" | "ncua" | "uninsured"
      listing_status_enum: "draft" | "active" | "paused" | "scheduled"
      query_event_status_enum: "ok" | "invalid_args" | "error"
      rate_earned_in_enum:
        | "checking"
        | "sub_account"
        | "savings"
        | "money_market_account"
        | "money_market_fund"
        | "cash_sweep"
        | "treasury_securities"
        | "certificate_of_deposit"
        | "investment_portfolio"
      rtp_network_enum: "fednow" | "rtp_network" | "both" | "none"
      target_segment_category_enum: "industry_vertical" | "business_profile"
      target_segment_enum:
        | "ecommerce"
        | "retail_storefront"
        | "restaurant_food_service"
        | "content_creator_solopreneur"
        | "professional_services"
        | "real_estate"
        | "healthcare_practice"
        | "construction_trades"
        | "trucking_logistics"
        | "agriculture"
        | "saas_tech"
        | "nonprofit"
        | "small_business_digital_first"
        | "early_stage_startup"
        | "vc_backed"
        | "bootstrapped_solopreneur"
        | "established_smb"
        | "high_growth"
        | "side_hustle"
        | "international_finance_operations"
      traffic_source_enum:
        | "organic"
        | "llm"
        | "direct"
        | "social"
        | "search"
        | "referral"
        | "ai_assistant"
      verification_source_type:
        | "product_page"
        | "fee_schedule"
        | "rates"
        | "terms"
        | "promo"
        | "disclosure"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      amount_status_enum: ["set", "free", "not_published", "not_offered"],
      app_method_enum: ["online", "branch", "phone"],
      apy_balance_variation_enum: ["none", "tiered", "blended", "stepped"],
      apy_rate_variability_enum: ["fixed", "variable"],
      attribution_channel_enum: [
        "ai_chat",
        "ai_fetch",
        "ai_agent",
        "search",
        "social",
        "paid",
        "email",
        "referral",
        "internal",
        "direct",
        "unknown",
      ],
      compounding_frequency_enum: ["daily", "monthly", "quarterly", "annually"],
      deposit_product_type_enum: ["hysa", "money_market", "checking", "cd"],
      entity_type_enum: [
        "llc",
        "s_corp",
        "c_corp",
        "sole_prop",
        "partnership",
        "nonprofit",
      ],
      feature_category_enum: [
        "payment_rails",
        "cash_handling",
        "cards_and_atm",
        "online_banking",
        "fraud_protection",
        "account_management",
        "platform_integrations",
        "other",
        "treasury_services",
        "customer_service",
      ],
      fee_type_enum: [
        "monthly_maintenance",
        "overdraft",
        "non_sufficient_funds",
        "account_opening",
        "account_closing",
        "minimum_balance",
        "excess_transaction",
        "atm_foreign",
        "wire_domestic_outgoing",
        "wire_domestic_incoming",
        "wire_international_outgoing",
        "wire_international_incoming",
        "cash_deposit",
        "paper_statement",
        "dormancy",
        "returned_item",
        "stop_payment",
        "card_replacement",
        "foreign_transaction",
        "other",
        "transaction_fee",
        "check_payment",
        "same_day_ach",
        "instant_transaction",
      ],
      fee_unit_enum: [
        "per_wire",
        "per_100",
        "monthly",
        "percent",
        "per_transaction",
        "per_item",
        "per_check",
        "flat",
        "per_hour",
      ],
      institution_type_enum: [
        "national_bank",
        "regional_bank",
        "community_bank",
        "credit_union",
        "neobank",
        "fintech",
      ],
      insurance_type_enum: ["fdic", "ncua", "uninsured"],
      listing_status_enum: ["draft", "active", "paused", "scheduled"],
      query_event_status_enum: ["ok", "invalid_args", "error"],
      rate_earned_in_enum: [
        "checking",
        "sub_account",
        "savings",
        "money_market_account",
        "money_market_fund",
        "cash_sweep",
        "treasury_securities",
        "certificate_of_deposit",
        "investment_portfolio",
      ],
      rtp_network_enum: ["fednow", "rtp_network", "both", "none"],
      target_segment_category_enum: ["industry_vertical", "business_profile"],
      target_segment_enum: [
        "ecommerce",
        "retail_storefront",
        "restaurant_food_service",
        "content_creator_solopreneur",
        "professional_services",
        "real_estate",
        "healthcare_practice",
        "construction_trades",
        "trucking_logistics",
        "agriculture",
        "saas_tech",
        "nonprofit",
        "small_business_digital_first",
        "early_stage_startup",
        "vc_backed",
        "bootstrapped_solopreneur",
        "established_smb",
        "high_growth",
        "side_hustle",
        "international_finance_operations",
      ],
      traffic_source_enum: [
        "organic",
        "llm",
        "direct",
        "social",
        "search",
        "referral",
        "ai_assistant",
      ],
      verification_source_type: [
        "product_page",
        "fee_schedule",
        "rates",
        "terms",
        "promo",
        "disclosure",
      ],
    },
  },
} as const

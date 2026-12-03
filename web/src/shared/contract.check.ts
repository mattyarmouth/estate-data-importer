// GENERATED from shared/contract/responses.json by scripts/sync-shared.mjs – edit the original, then run: node scripts/sync-shared.mjs
// Real server responses. If this file doesn't type-check, the server and shared/api-types.ts disagree.
import type { AiStatus, Created, DecisionReply, Device, FileInfo, Hit, LeftOut, LoginReply, MappingData, Me, OkReply, PhoneApp, Project, ProjectSummary, QuestionsData, RecentGroup, RecordDetail, Results, Review, Run, ValuesPage } from "./api-types";

export const recorded = {
  me: {
    "email": "onboarding@example.com",
    "id": 1,
    "role": "user"
  } satisfies Me,
  devices: [
    {
      "current": false,
      "expires_at": "2027-01-02T22:12:45.478021+00:00",
      "id": 2,
      "kind": "phone",
      "last_used_at": "2026-12-03T22:12:45.478028+00:00",
      "name": "Pixel",
      "signed_in_at": "2026-12-03T22:12:45.480265+00:00"
    },
    {
      "current": true,
      "expires_at": "2026-12-04T06:12:45.340968+00:00",
      "id": 1,
      "kind": "browser",
      "last_used_at": "2026-12-03T22:12:45.340977+00:00",
      "name": "A browser",
      "signed_in_at": "2026-12-03T22:12:45.346563+00:00"
    }
  ] satisfies Device[],
  projects: [
    {
      "completed": false,
      "contacts": 1021,
      "created_at": "2026-12-03T22:12:45.514840+00:00",
      "files": 4,
      "files_done": 1,
      "id": 1,
      "light": "amber",
      "name": "Contract Lettings",
      "source_system": "OldCRM"
    }
  ] satisfies ProjectSummary[],
  project: {
    "completed": false,
    "completed_at": null,
    "deletes_on": null,
    "files": [
      {
        "created_at": "2026-12-03T22:12:45.775030+00:00",
        "error": null,
        "export": null,
        "id": 4,
        "name": "swapped_name_columns.csv",
        "progress_done": 8,
        "project_id": 1,
        "recipe_name": "Contract CRM",
        "rows": 8,
        "run": null,
        "size_bytes": 167,
        "status": "questions",
        "warnings": []
      },
      {
        "created_at": "2026-12-03T22:12:45.564347+00:00",
        "error": null,
        "export": {
          "error": null,
          "id": 1,
          "status": "done"
        },
        "id": 3,
        "name": "contacts_export.csv",
        "progress_done": 1000,
        "project_id": 1,
        "recipe_name": "Sample old CRM - contacts",
        "rows": 1000,
        "run": {
          "error": null,
          "id": 1,
          "progress_done": 1000,
          "progress_total": 1000,
          "status": "review",
          "summary": {
            "clean": 990,
            "review": 10,
            "total": 1000
          },
          "waiting": 2
        },
        "size_bytes": 125178,
        "status": "done",
        "warnings": []
      },
      {
        "created_at": "2026-12-03T22:12:45.549033+00:00",
        "error": null,
        "export": null,
        "id": 2,
        "name": "ambiguous_dates.csv",
        "progress_done": 5,
        "project_id": 1,
        "recipe_name": null,
        "rows": 5,
        "run": null,
        "size_bytes": 380,
        "status": "questions",
        "warnings": []
      },
      {
        "created_at": "2026-12-03T22:12:45.530262+00:00",
        "error": null,
        "export": null,
        "id": 1,
        "name": "swapped_name_columns.csv",
        "progress_done": 8,
        "project_id": 1,
        "recipe_name": "Contract CRM",
        "rows": 8,
        "run": null,
        "size_bytes": 167,
        "status": "questions",
        "warnings": []
      }
    ],
    "files_deleted_at": null,
    "id": 1,
    "name": "Contract Lettings",
    "retention_days": 30,
    "source_system": "OldCRM"
  } satisfies Project,
  file: {
    "created_at": "2026-12-03T22:12:45.564347+00:00",
    "error": null,
    "export": {
      "error": null,
      "id": 1,
      "status": "done"
    },
    "id": 3,
    "name": "contacts_export.csv",
    "progress_done": 1000,
    "project_id": 1,
    "project_name": "Contract Lettings",
    "recipe_name": "Sample old CRM - contacts",
    "rows": 1000,
    "run": {
      "error": null,
      "id": 1,
      "progress_done": 1000,
      "progress_total": 1000,
      "status": "review",
      "summary": {
        "clean": 990,
        "review": 10,
        "total": 1000
      },
      "waiting": 2
    },
    "size_bytes": 125178,
    "status": "done",
    "warnings": []
  } satisfies FileInfo,
  mapping: {
    "columns": [
      {
        "filled": 8,
        "name": "ID",
        "samples": [
          "S1",
          "S2",
          "S3",
          "S4",
          "S5",
          "S6"
        ]
      },
      {
        "filled": 8,
        "name": "Forename",
        "samples": [
          "Smith",
          "Jones",
          "Brown",
          "Taylor",
          "Wilson",
          "Walker"
        ]
      },
      {
        "filled": 8,
        "name": "Surname",
        "samples": [
          "John",
          "Peter",
          "David",
          "Mark",
          "Paul",
          "Adam"
        ]
      },
      {
        "filled": 8,
        "name": "Title",
        "samples": [
          "Mr"
        ]
      }
    ],
    "mapping": {
      "Forename": "first_name",
      "ID": "legacy_id",
      "Surname": "last_name",
      "Title": "title"
    },
    "preview": {
      "headers": [
        "ID",
        "Forename",
        "Surname",
        "Title"
      ],
      "rows": [
        [
          "S1",
          "Smith",
          "John",
          "Mr"
        ],
        [
          "S2",
          "Jones",
          "Peter",
          "Mr"
        ],
        [
          "S3",
          "Brown",
          "David",
          "Mr"
        ],
        [
          "S4",
          "Taylor",
          "Mark",
          "Mr"
        ],
        [
          "S5",
          "Wilson",
          "Paul",
          "Mr"
        ],
        [
          "S6",
          "Walker",
          "Adam",
          "Mr"
        ]
      ]
    },
    "recipe": {
      "name": "Contract CRM",
      "source": "saved:1",
      "version": 1
    },
    "rows": 8,
    "targets": [
      {
        "id": "legacy_id",
        "label": "Reference number from old system",
        "multi": false
      },
      {
        "id": "full_name",
        "label": "Full name (all in one)",
        "multi": false
      },
      {
        "id": "title",
        "label": "Title (Mr, Mrs...)",
        "multi": false
      },
      {
        "id": "first_name",
        "label": "First name",
        "multi": false
      },
      {
        "id": "last_name",
        "label": "Surname",
        "multi": false
      },
      {
        "id": "company",
        "label": "Company / organisation name",
        "multi": false
      }
    ],
    "warnings": []
  } satisfies MappingData,
  questions: {
    "answers": {},
    "auto": [
      "Names are written first name then surname, e.g. 'Mr John Smith'. Any that look reversed will be shown to you for checking."
    ],
    "questions": [
      {
        "default": "dmy",
        "id": "date_order:Created",
        "note": null,
        "options": [
          {
            "id": "dmy",
            "label": "Yes, day first (UK style)"
          },
          {
            "id": "mdy",
            "label": "No, month first (American style)"
          }
        ],
        "text": "We can't tell how dates in 'Created' are written – for example '01/02/2020' could be either. Are they day first?"
      }
    ],
    "recipe_name": null
  } satisfies QuestionsData,
  run: {
    "error": null,
    "file_id": 3,
    "id": 1,
    "progress_done": 1000,
    "progress_total": 1000,
    "status": "review"
  } satisfies Run,
  review: {
    "changes": [
      {
        "count": 150,
        "text": "Couples were split into two people"
      },
      {
        "count": 76,
        "text": "Titles were tidied (for example 'MRS.' to 'Mrs')"
      },
      {
        "count": 75,
        "text": "Names typed in all capitals or all lower case were given normal capitals"
      },
      {
        "count": 63,
        "text": "Names written 'Surname, First name' were split correctly"
      },
      {
        "count": 2,
        "text": "Phone numbers were written in one standard format"
      },
      {
        "count": 1,
        "text": "Garbled characters (like 'Â£') were repaired"
      }
    ],
    "decisions": {
      "decided": 8,
      "total": 10
    },
    "for_information": [
      {
        "code": "DUPLICATE_POSSIBLE",
        "consequence": "If you do nothing: both contacts are imported.",
        "decided": {
          "Keep both": 8
        },
        "description": "They share an email address or phone number with another contact. Both are kept.",
        "distinct_values": 8,
        "examples": [
          {
            "count": 1,
            "reference": "C-000175",
            "value": "oliver.grant@example.com"
          },
          {
            "count": 1,
            "reference": "C-000626",
            "value": "01632960784"
          },
          {
            "count": 1,
            "reference": "C-000708",
            "value": "07700900583"
          },
          {
            "count": 1,
            "reference": "C-000792",
            "value": "07700900568"
          },
          {
            "count": 1,
            "reference": "C-000817",
            "value": "07700900261"
          }
        ],
        "needs_decision": false,
        "options": [
          {
            "default": true,
            "id": "keep_both",
            "label": "Keep both"
          },
          {
            "default": false,
            "id": "exclude",
            "label": "Leave this copy out"
          }
        ],
        "recommendation": null,
        "records": 8,
        "severity": "warning",
        "title": "8 contacts might be duplicates",
        "undecided_records": 0
      },
      {
        "code": "DATE_PLACEHOLDER",
        "consequence": "If you do nothing: imported with no date.",
        "decided": {
          "Leave the date blank": 1
        },
        "description": "Dates like 01/01/1900 or 31/12/2099 aren't real. We left them blank.",
        "distinct_values": 1,
        "examples": [
          {
            "count": 1,
            "reference": "C-000700",
            "value": "01/01/1900"
          }
        ],
        "needs_decision": false,
        "options": [
          {
            "default": true,
            "id": "ok",
            "label": "Leave the date blank"
          },
          {
            "default": false,
            "id": "edit_value",
            "label": "Enter the correct date"
          }
        ],
        "recommendation": null,
        "records": 1,
        "severity": "warning",
        "title": "1 date is a placeholder",
        "undecided_records": 0
      },
      {
        "code": "EMAIL_INVALID",
        "consequence": "If you do nothing: imported without an email. What was there is kept in the notes.",
        "decided": {
          "Leave the email blank": 1
        },
        "description": "We didn't put them in the email field. We kept them in the notes.",
        "distinct_values": 1,
        "examples": [
          {
            "count": 1,
            "reference": "C-000631",
            "value": "not an email"
          }
        ],
        "needs_decision": false,
        "options": [
          {
            "default": true,
            "id": "ok",
            "label": "Leave the email blank"
          },
          {
            "default": false,
            "id": "edit_value",
            "label": "Type the correct email"
          }
        ],
        "recommendation": null,
        "records": 1,
        "severity": "warning",
        "title": "1 email address isn't valid",
        "undecided_records": 0
      },
      {
        "code": "EMAIL_POSSIBLE_TYPO",
        "consequence": "If you do nothing: imported with the email exactly as written.",
        "decided": {
          "Use the suggested correction": 1
        },
        "description": "For example 'gmial.com'. We've kept them as written unless you choose otherwise.",
        "distinct_values": 1,
        "examples": [
          {
            "count": 1,
            "reference": "C-000383",
            "value": "j.smith@gmial.com"
          }
        ],
        "needs_decision": false,
        "options": [
          {
            "default": false,
            "id": "use_suggestion",
            "label": "Use the suggested correction"
          },
          {
            "default": true,
            "id": "keep_as_written",
            "label": "Keep as written"
          },
          {
            "default": false,
            "id": "edit_value",
            "label": "Type the correct email"
          }
        ],
        "recommendation": null,
        "records": 1,
        "severity": "warning",
        "title": "1 email address might have a typo",
        "undecided_records": 0
      },
      {
        "code": "NAME_INITIAL_UNASSIGNED",
        "consequence": "If you do nothing: imported as two people with the surname only; the initial stays on the addressee line.",
        "decided": {
          "Keep as it is": 1
        },
        "description": "For example 'Mr & Mrs J Smith'. We kept it in the addressee line exactly as written.",
        "distinct_values": 1,
        "examples": [
          {
            "count": 1,
            "reference": "C-000169",
            "value": "MR & MRS J SMITH"
          }
        ],
        "needs_decision": false,
        "options": [
          {
            "default": true,
            "id": "ok",
            "label": "Keep as it is"
          },
          {
            "default": false,
            "id": "edit",
            "label": "Type the correct name"
          }
        ],
        "recommendation": null,
        "records": 1,
        "severity": "warning",
        "title": "1 couple has an initial or first name we couldn't give to one person",
        "undecided_records": 0
      },
      {
        "code": "PHONE_DAMAGED",
        "consequence": "If you do nothing: imported without this phone number. What was there is kept in the notes.",
        "decided": {
          "Leave the phone blank": 1
        },
        "description": "They look like '7.7E+09', which happens when a file is saved in Excel. The digits are lost. We kept what was there in the notes.",
        "distinct_values": 1,
        "examples": [
          {
            "count": 1,
            "reference": "C-000803",
            "value": "7.7009E+09"
          }
        ],
        "needs_decision": false,
        "options": [
          {
            "default": true,
            "id": "ok",
            "label": "Leave the phone blank"
          },
          {
            "default": false,
            "id": "edit_value",
            "label": "Type the correct phone number"
          }
        ],
        "recommendation": null,
        "records": 1,
        "severity": "warning",
        "title": "1 phone number was damaged before export",
        "undecided_records": 0
      }
    ],
    "health": {
      "left_out": 4,
      "ready": 980,
      "total": 1000,
      "waiting": 2,
      "with_note": 14
    },
    "needs_decision": [
      {
        "code": "NAME_MISSING",
        "consequence": "If you do nothing: these contacts won't be imported. They'll be listed in the 'not imported' file.",
        "decided": {},
        "description": "These rows have no name at all. Type a name in, or leave them out.",
        "distinct_values": 1,
        "examples": [
          {
            "count": 1,
            "reference": "C-000929",
            "value": ""
          }
        ],
        "needs_decision": true,
        "options": [
          {
            "default": false,
            "id": "edit",
            "label": "Type the correct name"
          },
          {
            "default": false,
            "id": "exclude",
            "label": "Leave out"
          }
        ],
        "recommendation": {
          "action": "edit",
          "applicable_records": 0,
          "breakdown": [
            {
              "label": "Type the correct name",
              "records": 1
            }
          ],
          "label": "Type the correct name",
          "reason": "This contact has a phone number or email, so it's worth finding the real name (for example in the old system) rather than leaving it out.",
          "single": true
        },
        "records": 1,
        "severity": "blocker",
        "title": "1 contact has no name",
        "undecided_records": 1
      },
      {
        "code": "NAME_TITLES_ONLY",
        "consequence": "If you do nothing: these contacts won't be imported. They'll be listed in the 'not imported' file.",
        "decided": {},
        "description": "For example 'Mr & Mrs' with no surname. Type the name in, or leave them out.",
        "distinct_values": 1,
        "examples": [
          {
            "count": 1,
            "reference": "C-000181",
            "value": "Mr & Mrs"
          }
        ],
        "needs_decision": true,
        "options": [
          {
            "default": false,
            "id": "edit",
            "label": "Type the correct name"
          },
          {
            "default": false,
            "id": "exclude",
            "label": "Leave out"
          }
        ],
        "recommendation": {
          "action": "edit",
          "applicable_records": 0,
          "breakdown": [
            {
              "label": "Type the correct name",
              "records": 1
            }
          ],
          "label": "Type the correct name",
          "reason": "Taken from their email address (jacob.davies498@example.org). Check it's right before you use it.",
          "single": true
        },
        "records": 1,
        "severity": "blocker",
        "title": "1 name has a title but no name",
        "undecided_records": 1
      },
      {
        "code": "NAME_EXECUTORS",
        "consequence": "If you do nothing: these contacts won't be imported. They'll be listed in the 'not imported' file.",
        "decided": {
          "Bring in as an organisation": 1
        },
        "description": "For example 'Exors of the late Mrs M Taylor'. Choose how to bring them in.",
        "distinct_values": 1,
        "examples": [
          {
            "count": 1,
            "reference": "C-000360",
            "value": "Exors of the late Mrs M Taylor"
          }
        ],
        "needs_decision": false,
        "options": [
          {
            "default": false,
            "id": "import_as_organisation",
            "label": "Bring in as an organisation"
          },
          {
            "default": false,
            "id": "edit",
            "label": "Type the correct name"
          },
          {
            "default": false,
            "id": "exclude",
            "label": "Leave out"
          }
        ],
        "recommendation": null,
        "records": 1,
        "severity": "blocker",
        "title": "1 contact is executors or a deceased person's estate",
        "undecided_records": 0
      },
      {
        "code": "NAME_JUNK",
        "consequence": "If you do nothing: these contacts won't be imported. They'll be listed in the 'not imported' file.",
        "decided": {
          "Leave out": 4
        },
        "description": "Things like 'Occupier', 'TBC', 'test' or a phone number were typed where the name should be.",
        "distinct_values": 4,
        "examples": [
          {
            "count": 1,
            "reference": "C-000158",
            "value": "Occupier"
          },
          {
            "count": 1,
            "reference": "C-000401",
            "value": "07700 900555"
          },
          {
            "count": 1,
            "reference": "C-000531",
            "value": "TBC"
          },
          {
            "count": 1,
            "reference": "C-000795",
            "value": "test test"
          }
        ],
        "needs_decision": false,
        "options": [
          {
            "default": false,
            "id": "exclude",
            "label": "Leave out"
          },
          {
            "default": false,
            "id": "edit",
            "label": "Type the correct name"
          }
        ],
        "recommendation": null,
        "records": 4,
        "severity": "blocker",
        "title": "4 names don't look like real names",
        "undecided_records": 0
      },
      {
        "code": "NAME_ORDER_UNCLEAR",
        "consequence": "If you do nothing: these contacts won't be imported. They'll be listed in the 'not imported' file.",
        "decided": {
          "They're surname first – swap them": 2
        },
        "description": "These look like they might be written surname first. We haven't changed them.",
        "distinct_values": 2,
        "examples": [
          {
            "count": 1,
            "reference": "C-000036",
            "value": "SMITH John"
          },
          {
            "count": 1,
            "reference": "C-000204",
            "value": "Taylor Grace"
          }
        ],
        "needs_decision": false,
        "options": [
          {
            "default": false,
            "id": "surname_first",
            "label": "They're surname first – swap them"
          },
          {
            "default": false,
            "id": "first_name_first",
            "label": "They're right as written"
          },
          {
            "default": false,
            "id": "edit",
            "label": "Type the correct name"
          },
          {
            "default": false,
            "id": "exclude",
            "label": "Leave out"
          }
        ],
        "recommendation": null,
        "records": 2,
        "severity": "blocker",
        "title": "We couldn't tell which part is the first name in 2 names",
        "undecided_records": 0
      },
      {
        "code": "NOTES_CARD_NUMBER",
        "consequence": "If you do nothing: these contacts won't be imported. They'll be listed in the 'not imported' file.",
        "decided": {
          "Hide the card number (recommended)": 1
        },
        "description": "Card numbers must not be stored. We recommend hiding the number.",
        "distinct_values": 1,
        "examples": [
          {
            "count": 1,
            "reference": "C-000932",
            "value": "Paid by card [card number removed - ends 1111] exp 12/27"
          }
        ],
        "needs_decision": false,
        "options": [
          {
            "default": false,
            "id": "redact",
            "label": "Hide the card number (recommended)"
          },
          {
            "default": false,
            "id": "remove_notes",
            "label": "Remove the whole note"
          },
          {
            "default": false,
            "id": "exclude",
            "label": "Leave out"
          }
        ],
        "recommendation": null,
        "records": 1,
        "severity": "blocker",
        "title": "1 note looks like it contains a payment card number",
        "undecided_records": 0
      }
    ],
    "older_rules": false,
    "summary": {
      "clean": 990,
      "review": 10,
      "total": 1000
    },
    "waiting_records": 2
  } satisfies Review,
  values: {
    "consequence": "If you do nothing: these contacts won't be imported. They'll be listed in the 'not imported' file.",
    "description": "These look like they might be written surname first. We haven't changed them.",
    "field_kind": "name",
    "items": [
      {
        "ai_note": null,
        "context": {
          "address": "49 Church Lane, Great Yarmouth, NR30 8JU",
          "created": "2025-10-13",
          "emails": [
            "hannah.fletcher503@example.co.uk"
          ],
          "line": 37,
          "name": "SMITH John",
          "notes": null,
          "phones": [
            "07700900301"
          ],
          "read_as": "",
          "reference": "C-000036",
          "role": "landlord",
          "row": 36
        },
        "decision": {
          "action": "surname_first",
          "label": "They're surname first – swap them",
          "reason": "'SMITH' is in capitals and 'John' isn't. Old systems often write surnames in capitals, so this is probably surname first.",
          "source": "rule",
          "value": null
        },
        "fingerprint": "82494e6daa453de0",
        "previews": {
          "first_name_first": "Smith John",
          "surname_first": "John Smith"
        },
        "recommendation": {
          "action": "surname_first",
          "apply_ready": true,
          "label": "They're surname first – swap them",
          "reason": "'SMITH' is in capitals and 'John' isn't. Old systems often write surnames in capitals, so this is probably surname first.",
          "value": null
        },
        "records": 1,
        "reference": "C-000036",
        "row": 36,
        "shared": false,
        "value": "SMITH John"
      },
      {
        "ai_note": null,
        "context": {
          "address": "155 Manor Close, Bath, BA1 7PQ",
          "created": "2012-12-31",
          "emails": [],
          "line": 206,
          "name": "Taylor Grace",
          "notes": null,
          "phones": [
            "07700900339"
          ],
          "read_as": "",
          "reference": "C-000204",
          "role": "vendor",
          "row": 204
        },
        "decision": {
          "action": "surname_first",
          "label": "They're surname first – swap them",
          "reason": "'Taylor' is usually a surname and 'Grace' is usually a first name.",
          "source": "rule",
          "value": null
        },
        "fingerprint": "c99d9ee17e6d72f7",
        "previews": {
          "first_name_first": "Taylor Grace",
          "surname_first": "Grace Taylor"
        },
        "recommendation": {
          "action": "surname_first",
          "apply_ready": true,
          "label": "They're surname first – swap them",
          "reason": "'Taylor' is usually a surname and 'Grace' is usually a first name.",
          "value": null
        },
        "records": 1,
        "reference": "C-000204",
        "row": 204,
        "shared": false,
        "value": "Taylor Grace"
      }
    ],
    "options": [
      {
        "default": false,
        "id": "surname_first",
        "label": "They're surname first – swap them"
      },
      {
        "default": false,
        "id": "first_name_first",
        "label": "They're right as written"
      },
      {
        "default": false,
        "id": "edit",
        "label": "Type the correct name"
      },
      {
        "default": false,
        "id": "exclude",
        "label": "Leave out"
      }
    ],
    "page": 1,
    "page_size": 25,
    "title": "We couldn't tell which part is the first name in 2 names",
    "total": 2
  } satisfies ValuesPage,
  left_out: {
    "counts": {
      "left_out": 4,
      "waiting": 2
    },
    "left_out": [
      {
        "code": "NAME_JUNK",
        "fingerprint": "f084e67a29be9edf",
        "name": "Occupier",
        "reason": "Not a real name (like 'Occupier' or 'TBC')",
        "reference": "C-000158",
        "row": 158,
        "state": "left_out"
      },
      {
        "code": "NAME_JUNK",
        "fingerprint": "d62fb309092dcfb6",
        "name": "07700 900555",
        "reason": "Not a real name (like 'Occupier' or 'TBC')",
        "reference": "C-000401",
        "row": 401,
        "state": "left_out"
      },
      {
        "code": "NAME_JUNK",
        "fingerprint": "057e4d2442b6afd4",
        "name": "TBC",
        "reason": "Not a real name (like 'Occupier' or 'TBC')",
        "reference": "C-000531",
        "row": 531,
        "state": "left_out"
      },
      {
        "code": "NAME_JUNK",
        "fingerprint": "65f318a02a316bc7",
        "name": "test test",
        "reason": "Not a real name (like 'Occupier' or 'TBC')",
        "reference": "C-000795",
        "row": 795,
        "state": "left_out"
      }
    ],
    "waiting": [
      {
        "code": "NAME_TITLES_ONLY",
        "fingerprint": "0cd6f7b67b99f011",
        "name": "Mr & Mrs",
        "reason": "A title but no name",
        "reference": "C-000181",
        "row": 181,
        "state": "waiting"
      },
      {
        "code": "NAME_MISSING",
        "fingerprint": "0a2bc3464572456e",
        "name": "",
        "reason": "No name",
        "reference": "C-000929",
        "row": 929,
        "state": "waiting"
      }
    ]
  } satisfies LeftOut,
  decision_groups: [
    {
      "at": "2026-12-03T22:12:46.488683+00:00",
      "choice": "Leave out",
      "group_id": "a85f3244-932f-4218-b9cc-2ee833d802b6",
      "records": 4,
      "source": "person",
      "title": "Not a real name (like 'Occupier' or 'TBC')"
    },
    {
      "at": "2026-12-03T22:12:46.322257+00:00",
      "choice": "Leave the postcode blank",
      "group_id": "ace5c4bc-f6a4-4a5f-afba-935b3af130c5",
      "records": 1,
      "source": "rule",
      "title": "Postcodes aren't valid UK postcodes"
    },
    {
      "at": "2026-12-03T22:12:46.315130+00:00",
      "choice": "Keep as it is",
      "group_id": "ace5c4bc-f6a4-4a5f-afba-935b3af130c5",
      "records": 1,
      "source": "rule",
      "title": "Couples have an initial or first name we couldn't give to one person"
    },
    {
      "at": "2026-12-03T22:12:46.307172+00:00",
      "choice": "Keep both",
      "group_id": "ace5c4bc-f6a4-4a5f-afba-935b3af130c5",
      "records": 8,
      "source": "rule",
      "title": "Contacts might be duplicates"
    },
    {
      "at": "2026-12-03T22:12:46.300300+00:00",
      "choice": "Leave the email blank",
      "group_id": "ace5c4bc-f6a4-4a5f-afba-935b3af130c5",
      "records": 1,
      "source": "rule",
      "title": "Email addresses aren't valid"
    },
    {
      "at": "2026-12-03T22:12:46.260178+00:00",
      "choice": "Leave the phone blank",
      "group_id": "ace5c4bc-f6a4-4a5f-afba-935b3af130c5",
      "records": 1,
      "source": "rule",
      "title": "Phone numbers were damaged before export"
    }
  ] satisfies RecentGroup[],
  ai: {
    "available": true,
    "eligible": {
      "need_decision": 2,
      "new_values": 0,
      "records": 2,
      "values": 2,
      "worth_checking": 0
    },
    "latest": {
      "ai_undone": false,
      "by_ai": 0,
      "by_rules": 18,
      "cost_usd": 0,
      "done": 17,
      "error": null,
      "finished_at": "2026-12-03T22:12:46.323954+00:00",
      "groups": [
        {
          "ai_examples": [],
          "by_ai": {},
          "by_rules": {
            "They're surname first – swap them": 2
          },
          "code": "NAME_ORDER_UNCLEAR",
          "left": 0,
          "left_examples": [],
          "severity": "blocker",
          "title": "Couldn't tell the first name from the surname"
        },
        {
          "ai_examples": [],
          "by_ai": {},
          "by_rules": {},
          "code": "NAME_JUNK",
          "left": 4,
          "left_examples": [
            {
              "fingerprint": "057e4d2442b6afd4",
              "reason": "Not sure.",
              "suggestion": null,
              "value": "TBC",
              "why_not": "It wasn't sure."
            },
            {
              "fingerprint": "65f318a02a316bc7",
              "reason": "Not sure.",
              "suggestion": null,
              "value": "test test",
              "why_not": "It wasn't sure."
            },
            {
              "fingerprint": "d62fb309092dcfb6",
              "reason": "Not sure.",
              "suggestion": null,
              "value": "07700 900555",
              "why_not": "It wasn't sure."
            },
            {
              "fingerprint": "f084e67a29be9edf",
              "reason": "Not a contact.",
              "suggestion": "Leave out",
              "value": "Occupier",
              "why_not": "This contact has a phone number or email, so a person should decide whether to leave it out."
            }
          ],
          "severity": "blocker",
          "title": "Not a real name (like 'Occupier' or 'TBC')"
        },
        {
          "ai_examples": [],
          "by_ai": {},
          "by_rules": {},
          "code": "NAME_MISSING",
          "left": 1,
          "left_examples": [
            {
              "fingerprint": "0a2bc3464572456e",
              "reason": "Not sure.",
              "suggestion": null,
              "value": "",
              "why_not": "It wasn't sure."
            }
          ],
          "severity": "blocker",
          "title": "No name"
        },
        {
          "ai_examples": [],
          "by_ai": {},
          "by_rules": {},
          "code": "NAME_TITLES_ONLY",
          "left": 1,
          "left_examples": [
            {
              "fingerprint": "0cd6f7b67b99f011",
              "reason": "Not sure.",
              "suggestion": null,
              "value": "Mr & Mrs",
              "why_not": "It wasn't sure."
            }
          ],
          "severity": "blocker",
          "title": "A title but no name"
        },
        {
          "ai_examples": [],
          "by_ai": {},
          "by_rules": {
            "Bring in as an organisation": 1
          },
          "code": "NAME_EXECUTORS",
          "left": 0,
          "left_examples": [],
          "severity": "blocker",
          "title": "Executors or a deceased person's estate"
        },
        {
          "ai_examples": [],
          "by_ai": {},
          "by_rules": {
            "Keep as it is": 1
          },
          "code": "NAME_INITIAL_UNASSIGNED",
          "left": 0,
          "left_examples": [],
          "severity": "warning",
          "title": "Couples have an initial or first name we couldn't give to one person"
        }
      ],
      "id": 1,
      "left_by_ai": 6,
      "model": "claude-sonnet-5-5",
      "rules_undone": false,
      "started_at": "2026-12-03T22:12:46.195695+00:00",
      "status": "done",
      "still_waiting": {
        "need_decision": 2,
        "worth_checking": 0
      },
      "total": 17
    },
    "model": "claude-sonnet-5-5"
  } satisfies AiStatus,
  results: {
    "export": {
      "batch_id": "P1-F3-R1-01",
      "changes": [
        {
          "count": 150,
          "text": "Couples were split into two people"
        },
        {
          "count": 76,
          "text": "Titles were tidied (for example 'MRS.' to 'Mrs')"
        },
        {
          "count": 75,
          "text": "Names typed in all capitals or all lower case were given normal capitals"
        },
        {
          "count": 63,
          "text": "Names written 'Surname, First name' were split correctly"
        },
        {
          "count": 18,
          "text": "Your review decisions were applied"
        },
        {
          "count": 2,
          "text": "Phone numbers were written in one standard format"
        }
      ],
      "counts": {
        "failed_preflight": 0,
        "imported": 994,
        "left_out_by_choice": 4,
        "not_imported": 6,
        "rows_in": 1000,
        "waiting_for_review": 2
      },
      "error": null,
      "files": [
        {
          "bytes": 246107,
          "kind": "import",
          "name": "contacts_import_P1-F3-R1-01.csv",
          "rows": 994,
          "sha256": "63248e2517d09e21e2c07a1f4384e94d07904b35b456e227acf1385230adc3f3"
        },
        {
          "bytes": 623,
          "kind": "not_imported",
          "name": "not_imported_P1-F3-R1-01.csv",
          "rows": 6,
          "sha256": "9db0e384a40f9ce0dd050614f57b18a23f5a8fdc063eadb36231aa6619b86d6d"
        },
        {
          "bytes": 2557,
          "kind": "summary",
          "name": "summary_P1-F3-R1-01.html",
          "rows": null,
          "sha256": "1b45fc623e26692f8a7d300f8390b569a3cfd1a8abfb684ca48b008b4afe11f4"
        }
      ],
      "id": 1,
      "reasons": [
        {
          "count": 4,
          "text": "Not a real name (like 'Occupier' or 'TBC')"
        },
        {
          "count": 1,
          "text": "A title but no name"
        },
        {
          "count": 1,
          "text": "No name"
        }
      ],
      "status": "done"
    }
  } satisfies Results,
  explain: [
    {
      "file": "contacts_export.csv",
      "name": "Smith & Taylor Estates Ltd",
      "reference": "C-000054",
      "row": 54,
      "run_id": 1,
      "status": "clean"
    },
    {
      "file": "contacts_export.csv",
      "name": "MR ADAM TAYLOR",
      "reference": "C-000108",
      "row": 108,
      "run_id": 1,
      "status": "clean"
    },
    {
      "file": "contacts_export.csv",
      "name": "Ms Zara Taylor",
      "reference": "C-000120",
      "row": 120,
      "run_id": 1,
      "status": "clean"
    },
    {
      "file": "contacts_export.csv",
      "name": "Mr Daniel Taylor",
      "reference": "C-000156",
      "row": 156,
      "run_id": 1,
      "status": "clean"
    },
    {
      "file": "contacts_export.csv",
      "name": "Mrs Emily Taylor",
      "reference": "C-000184",
      "row": 184,
      "run_id": 1,
      "status": "clean"
    },
    {
      "file": "contacts_export.csv",
      "name": "Taylor Grace",
      "reference": "C-000204",
      "row": 204,
      "run_id": 1,
      "status": "review"
    }
  ] satisfies Hit[],
  record: {
    "changes": [],
    "file": "contacts_export.csv",
    "final": {
      "Address1": "128 Manor Close",
      "Address2": "",
      "Address3": "",
      "Addressee": "Smith & Taylor Estates Ltd",
      "ContactType": "organisation",
      "County": "",
      "CreatedDate": "04/12/2021",
      "Email": "",
      "Email2": "",
      "FirstName1": "",
      "FirstName2": "",
      "Initials1": "",
      "Initials2": "",
      "Landline": "",
      "LastName1": "",
      "LastName2": "",
      "LegacyRef": "C-000054",
      "MiddleNames1": "",
      "MiddleNames2": "",
      "Mobile": "07700900773",
      "Notes": "",
      "OrganisationName": "Smith & Taylor Estates Ltd",
      "OtherPhone": "",
      "Postcode": "SA1 5JH",
      "Role": "landlord",
      "Salutation": "",
      "Suffix1": "",
      "Suffix2": "",
      "Title1": "",
      "Title2": "",
      "Town": "Swansea"
    },
    "issues": [],
    "line": 55,
    "original": {
      "Addr1": "128 Manor Close",
      "ContactID": "C-000054",
      "ContactType": "Landlord",
      "Created": "04/12/2021",
      "Fullname": "Smith & Taylor Estates Ltd",
      "PCode": "SA1 5JH",
      "Tel1": "07700 900 773",
      "Town": "Swansea"
    },
    "outcome": "Will be imported",
    "reference": "C-000054",
    "row": 54,
    "status": "imported"
  } satisfies RecordDetail,
  phone_app: {
    "android": null
  } satisfies PhoneApp,
  login_reply: {
    "ok": true,
    "token": "redacted"
  } satisfies LoginReply,
  create_project_reply: {
    "id": 1
  } satisfies Created,
  upload_reply: {
    "id": 3
  } satisfies Created,
  export_reply: {
    "id": 1
  } satisfies Created,
  decision_reply: {
    "group_id": "16828741-26f3-40c0-9b9d-c4d86d339a40",
    "message": "1 contact will be left out.",
    "records": 1
  } satisfies DecisionReply,
  undo_reply: {
    "ok": true
  } satisfies OkReply,
};

"""All plain-English text shown to users. Codes and rule IDs are never shown in the UI."""
from __future__ import annotations

ISSUE_TEXT: dict[str, tuple[str, str]] = {
    # code: (title with {n} = count, explanation)
    "NAME_MISSING": ("{n} contacts have no name",
                     "These rows have no name at all. Type a name in, or leave them out."),
    "NAME_JUNK": ("{n} names don't look like real names",
                  "Things like 'Occupier', 'TBC', 'test' or a phone number were typed where the name should be."),
    "NAME_TITLES_ONLY": ("{n} names have a title but no name",
                         "For example 'Mr & Mrs' with no surname. Type the name in, or leave them out."),
    "NAME_ORDER_UNCLEAR": ("We couldn't tell which part is the first name in {n} names",
                           "These look like they might be written surname first. We haven't changed them."),
    "NAME_EXECUTORS": ("{n} contacts are executors or a deceased person's estate",
                       "For example 'Exors of the late Mrs M Taylor'. Choose how to bring them in."),
    "NAME_POSSIBLE_ORGANISATION": ("{n} names might be companies rather than people",
                                   "They contain words like 'Lettings' or 'Properties' but no 'Ltd' or 'LLP'."),
    "NAME_SINGLE_WORD": ("{n} names are a single word",
                         "We can't tell if the word is a first name or a surname."),
    "NAME_TOO_MANY_PEOPLE": ("{n} contacts list more than two people",
                             "The import only has room for two people per contact. Edit the name to keep two."),
    "NAME_UNPARSED": ("We couldn't read {n} names safely",
                      "The name is in an unusual format. Type it in the right way, or leave it out."),
    "NOTES_CARD_NUMBER": ("{n} notes look like they contain a payment card number",
                          "Card numbers must not be stored. We recommend hiding the number."),
    "VALUE_TOO_LONG": ("{n} values are too long for the import",
                       "We can shorten them and keep the full text in the notes, or leave the record out."),
    "NAME_INITIAL_UNASSIGNED": ("{n} couples have an initial or first name we couldn't give to one person",
                                "For example 'Mr & Mrs J Smith'. We kept it in the addressee line exactly as written."),
    "PHONE_DAMAGED": ("{n} phone numbers were damaged before export",
                      "They look like '7.7E+09', which happens when a file is saved in Excel. The digits are lost. "
                      "We kept what was there in the notes."),
    "PHONE_UNRECOGNISED": ("{n} phone numbers aren't valid UK numbers",
                           "We didn't put them in the phone fields. We kept them in the notes."),
    "EMAIL_INVALID": ("{n} email addresses aren't valid",
                      "We didn't put them in the email field. We kept them in the notes."),
    "EMAIL_POSSIBLE_TYPO": ("{n} email addresses might have a typo",
                            "For example 'gmial.com'. We've kept them as written unless you choose otherwise."),
    "POSTCODE_INVALID": ("{n} postcodes aren't valid UK postcodes",
                         "We left the postcode blank and kept what was there in the notes."),
    "DATE_PLACEHOLDER": ("{n} dates are placeholders",
                         "Dates like 01/01/1900 or 31/12/2099 aren't real. We left them blank."),
    "DATE_UNREADABLE": ("{n} dates couldn't be read",
                        "We left them blank and kept what was there in the notes."),
    "DATE_TWO_DIGIT_YEAR": ("{n} dates have a two-digit year",
                            "We can't be sure of the century, so we left them blank and kept them in the notes."),
    "DATE_CONFLICTS_WITH_FILE_FORMAT": ("{n} dates don't fit the date format you confirmed",
                                        "We left them blank and kept what was there in the notes."),
    "ROLE_UNKNOWN": ("{n} contact types weren't recognised",
                     "We left the contact type blank and kept what was there in the notes."),
    "DUPLICATE_POSSIBLE": ("{n} contacts might be duplicates",
                           "They share an email address or phone number with another contact. Both are kept."),
    "LEGACY_ID_DUPLICATE": ("{n} contacts share a reference number with another contact",
                            "The old system's ID appears more than once. Both are kept."),
    "ROW_EXTRA_VALUES": ("{n} rows had more values than there are columns",
                         "The extra values were kept in the notes. The file may have stray commas."),
    "ENGINE_ERROR": ("{n} rows couldn't be processed",
                     "Something unexpected went wrong with these rows. They will be left out; "
                     "please use 'Something looks wrong' so we can fix it."),
}

OPTION_TEXT: dict[str, str] = {
    "edit": "Type the correct name",
    "exclude": "Leave out",
    "surname_first": "They're surname first – swap them",
    "first_name_first": "They're right as written",
    "import_as_organisation": "Bring in as an organisation",
    "import_as_person": "Bring in as a person",
    "use_as_surname": "Use the word as the surname",
    "use_as_first_name": "Use the word as the first name",
    "redact": "Hide the card number (recommended)",
    "remove_notes": "Remove the whole note",
    "shorten_move_rest_to_notes": "Shorten it and keep the full text in the notes",
    "ok": "OK",
    "keep_as_written": "Keep as written",
    "use_suggestion": "Use the suggested correction",
    "keep_both": "Keep both",
}

CHANGE_TEXT: dict[str, str] = {
    "NAME.RECASE": "Names typed in all capitals or all lower case were given normal capitals",
    "NAME.TITLE": "Titles were tidied (for example 'MRS.' to 'Mrs')",
    "NAME.COMMA_SURNAME_FIRST": "Names written 'Surname, First name' were split correctly",
    "NAME.COUPLE_SPLIT": "Couples were split into two people",
    "NAME.FILE_ORDER_SURNAME_FIRST": "Names were read surname first, as confirmed for this file",
    "NAME.COLUMNS_SWAPPED": "First name and surname columns were swapped, as confirmed for this file",
    "PHONE.LEADING_ZERO": "Phone numbers missing their first 0 had it put back",
    "PHONE.SPLIT": "Cells holding more than one phone number were split",
    "PHONE.FORMAT": "Phone numbers were written in one standard format",
    "PHONE.EXTRA_TO_NOTES": "Extra phone numbers that didn't fit the import were kept in the notes",
    "EMAIL.SPLIT": "Cells holding more than one email address were split",
    "EMAIL.LOWERCASE_DOMAIN": "Email addresses had the part after @ put in lower case",
    "EMAIL.EXTRA_TO_NOTES": "Extra email addresses that didn't fit the import were kept in the notes",
    "POSTCODE.FORMAT": "Postcodes were written in the standard format (for example SW1A 1AA)",
    "POSTCODE.MOVED": "Postcodes typed in the wrong address column were moved to the postcode field",
    "DATE.EXCEL_NUMBER": "Dates stored as Excel numbers were turned back into dates",
    "DATE.ISO": "Dates were read and written in one standard format",
    "TEXT.ENCODING": "Garbled characters (like 'Â£') were repaired",
    "TEXT.FORMULA_GUARD": "Cells that could run as spreadsheet formulas were made safe",
    "TEXT.EXTRA_VALUES_TO_NOTES": "Stray extra values were kept in the notes",
    "ID.GENERATED": "Rows with no reference number were given one based on their row",
    "ROLE.MAPPED": "Contact types were matched to the new system's list",
    "DECISION.APPLIED": "Your review decisions were applied",
}

NOT_IMPORTED_TEXT: dict[str, str] = {
    "waiting": "Still waiting for a decision: {title}",
    "excluded": "You chose to leave this out: {title}",
    "required": "Missing required value: {column}",
    "allowed": "Value '{value}' isn't allowed in {column}",
    "engine": "Couldn't be processed",
}


def issue_title(code: str, n: int) -> str:
    title = ISSUE_TEXT.get(code, ("{n} records need checking", ""))[0]
    if n == 1:
        title = (title.replace("{n} contacts have", "1 contact has").replace("{n} names have", "1 name has")
                 .replace("{n} names are", "1 name is").replace("{n} names don't", "1 name doesn't")
                 .replace("{n} contacts are", "1 contact is").replace("{n} contacts list", "1 contact lists")
                 .replace("{n} names might be companies", "1 name might be a company")
                 .replace("{n} values are", "1 value is").replace("{n} couples have", "1 couple has")
                 .replace("{n} phone numbers were", "1 phone number was")
                 .replace("{n} phone numbers aren't valid UK numbers", "1 phone number isn't a valid UK number")
                 .replace("{n} email addresses aren't valid", "1 email address isn't valid")
                 .replace("{n} email addresses might", "1 email address might")
                 .replace("{n} postcodes aren't valid UK postcodes", "1 postcode isn't a valid UK postcode")
                 .replace("{n} dates are placeholders", "1 date is a placeholder")
                 .replace("{n} dates couldn't", "1 date couldn't").replace("{n} dates have", "1 date has")
                 .replace("{n} dates don't fit", "1 date doesn't fit")
                 .replace("{n} contact types weren't", "1 contact type wasn't")
                 .replace("{n} contacts might be duplicates", "1 contact might be a duplicate")
                 .replace("{n} contacts share", "1 contact shares").replace("{n} rows had", "1 row had")
                 .replace("{n} rows couldn't", "1 row couldn't")
                 .replace("{n} notes look like they contain", "1 note looks like it contains"))
    return title.replace("{n}", f"{n:,}")


def issue_description(code: str) -> str:
    return ISSUE_TEXT.get(code, ("", ""))[1]


REASON_TEXT: dict[str, str] = {
    "NAME_MISSING": "No name",
    "NAME_JUNK": "Not a real name (like 'Occupier' or 'TBC')",
    "NAME_TITLES_ONLY": "A title but no name",
    "NAME_ORDER_UNCLEAR": "Couldn't tell the first name from the surname",
    "NAME_EXECUTORS": "Executors or a deceased person's estate",
    "NAME_POSSIBLE_ORGANISATION": "Might be a company rather than a person",
    "NAME_SINGLE_WORD": "The name is a single word",
    "NAME_TOO_MANY_PEOPLE": "More than two people on one contact",
    "NAME_UNPARSED": "Name in an unusual format",
    "NOTES_CARD_NUMBER": "Notes contain a payment card number",
    "VALUE_TOO_LONG": "A value is too long for the import",
    "ENGINE_ERROR": "Couldn't be processed",
}


def short_title(code: str) -> str:
    """A short label without a count - used for 'not imported' reasons and decision history."""
    if code in REASON_TEXT:
        return REASON_TEXT[code]
    t = ISSUE_TEXT.get(code, ("Needs checking", ""))[0]
    return t.replace("{n} ", "").replace("We couldn't tell", "Couldn't tell").strip().capitalize()


def option_label(option: str) -> str:
    return OPTION_TEXT.get(option, option)


def change_label(rule_id: str) -> str:
    return CHANGE_TEXT.get(rule_id.split("@")[0], "Other tidy-ups")

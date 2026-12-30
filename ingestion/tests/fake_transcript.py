"""Draws a made-up transcript with the same layout as goSFU's. Never commit a real one: this repo is public."""
import pymupdf

NAME = "Okonkwo-Reyes, Tamsin Q"
NUMBER = "301999123"
BIRTHDATE = "Oct 31"
SCHOOL = "Fictional Valley College"
PRIVATE = ["Okonkwo", "Reyes", "Tamsin", NUMBER, "Oct 31", "Fictional"]

BBA = ["Major in Business Administration, Bachelor of Business Administration- Co-operative Education Business",
       "Administration- Concentration in Finance"]
# code, title, repeat code, attempted, completed, grade, points, class average, class size
FALL = ("2024 Fall", ["Bachelor of Arts"], [
    ("BUS 232", "Business Statistics", "EXCM", "0.00", "0.00", "D", "0.00", "B", "214"),
    ("PSYC 100", "Intro.Psychology I", "", "3.00", "3.00", "B", "9.00", "B-", "412"),
    ("BUS 203", "Prof. Development - Launch", "", "1.00", "1.00", "P", "0.00", "-", "310"),
], ("4.00", "4.00", "9.00"), ("4.00", "19.00", "9.00"), ("3.00", "3.00"))
SPRING = ("2025 Spring", BBA, [
    ("BUS 232", "Business Statistics", "REIG", "3.00", "3.00", "B-", "8.01", "B-", "227"),
    ("BUS 360W", "Business Communication", "", "4.00", "4.00", "C-", "6.68", "B-", "33"),
], ("7.00", "7.00", "14.69"), ("11.00", "26.00", "23.69"), ("2.10", "2.37"))
ENROLLED = ("2025 Fall", BBA, [
    ("MACM 101", "Discrete Math I", "", "3.00", "0.00", "", "0.00", "-", "118"),
], ("3.00", "0.00", "0.00"), ("14.00", "26.00", "23.69"), ("0.00", "2.37"))


def put(page, x, y, text, right=False, size=8):
    if right:
        x -= pymupdf.get_text_length(text, fontsize=size)
    page.insert_text((x, y), text, fontsize=size)


def header(page, top, name, extra=None):
    for i, (label, value) in enumerate([("Student Name:", name), ("ID Number:", NUMBER), ("Birthdate:", BIRTHDATE)]):
        put(page, 19, top + 10 * i, label)
        put(page, 101, top + 10 * i + 1, value)
    put(page, 412, top - 3, "Date of Issue:")
    put(page, 527, top - 3, "December 24 2026")
    if extra:
        put(page, 19, top + 32, extra)


def term(page, y, data):
    name, program, courses, totals, cumulative, gpas = data
    put(page, 20, y, name)
    for line in program:
        y += 11
        put(page, 20, y, line)
    y += 14
    for x, a, b in [(20, "Course", ""), (86, "Description", ""), (295, "Repeated", ""), (338, "Units", "Attempted"),
                    (382, "Units", "Completed"), (436, "Grade", ""), (468, "Grade", "Points"),
                    (504, "Class", "Average"), (540, "Class", "Enrollment")]:
        put(page, x, y, a)
        put(page, x, y + 10, b)
    y += 10
    for code, title, repeat, attempted, completed, grade, points, average, size in courses:
        y += 14
        subject, number = code.split()
        put(page, 20, y, subject); put(page, 50, y, number)
        put(page, 86, y, title); put(page, 295, y, repeat)
        put(page, 372, y, attempted, True); put(page, 418, y, completed, True)
        put(page, 440, y, grade); put(page, 490, y, points, True)
        put(page, 518, y, average); put(page, 563, y, size, True)
    for label, row in (("Term Totals:", totals), ("Cumulative Totals:", cumulative)):
        y += 16
        put(page, 20, y + 1, label)
        for x, v in zip((372, 418, 490), row):
            put(page, x, y, v, True)
    y += 14
    put(page, 20, y, "Term GPA:"); put(page, 196, y, gpas[0])
    put(page, 297, y, "Cumulative GPA:"); put(page, 476, y, gpas[1])
    put(page, 20, y + 10, "Academic Standing:"); put(page, 137, y + 10, "Good Academic Standing")
    return y + 30


def build(name=NAME, extra=None, footer=None, terms=(FALL, SPRING, ENROLLED), **save):
    doc = pymupdf.open()
    for number in (1, 2):
        page = doc.new_page(width=612, height=792)
        centre = pymupdf.Point(300, 420)
        page.insert_text((90, 440), "UNOFFICIAL", fontsize=90, color=(.9, .9, .9),
                         morph=(centre, pymupdf.Matrix(45)))
        header(page, 94 if number == 1 else 80, name, extra)
        put(page, 19, 778, f"Page {number} of 2")
        if number == 1:
            put(page, 251, 80, "Unofficial Transcript", size=11)
            put(page, 18, 155, "Credentials Awarded")
            put(page, 18, 185, "Beginning of Undergraduate Record")
            put(page, 18, 207, "Transfer Credits")
            put(page, 43, 228, SCHOOL); put(page, 322, 228, "Total Units:"); put(page, 430, 228, "9.00")
            put(page, 43, 258, "Test Credits")
            put(page, 43, 278, "Test Credits Applied Toward Bachelor of Arts Program")
            put(page, 305, 289, "Units Attempted"); put(page, 390, 289, "Units Completed"); put(page, 470, 289, "Grade Points")
            put(page, 43, 299, "Test Transfer GPA:"); put(page, 165, 299, "0.00")
            put(page, 211, 299, "Test Transfer Totals:")
            for x in (345, 430):
                put(page, x, 300, "6.00")
            put(page, 499, 299, "0.00")
            term(page, 330, terms[0])
        else:
            y = 135 if extra else 118
            for data in terms[1:]:
                y = term(page, y, data)
            put(page, 230, y, "End of Undergraduate Record")
            put(page, 230, y + 20, "- - - End of Transcript - - -")
            if footer:
                put(page, 19, y + 40, footer)
    doc.set_metadata({"author": name, "title": f"Transcript {NUMBER}"})
    return doc.tobytes(**save)

import type { AcademicImportDocType } from "@/lib/academic-import/types";

export interface SyntheticAcademicSample {
  id: string;
  title: string;
  docType: AcademicImportDocType;
  fileName: string;
  description: string;
  text: string;
}

export const SYNTHETIC_ACADEMIC_SAMPLES: SyntheticAcademicSample[] = [
  {
    id: "sample-courses",
    title: "My Courses (Sample Sem-5)",
    docType: "my_courses",
    fileName: "sample-my-courses-sem5.txt",
    description: "5 synthetic enrolled courses matching Sample Timetable (CC & EC, anonymized)",
    text: `My Courses
Select Semester Sem-5
Course Code | Course Title | Course Type | Status | Credits
UE24EC341A | Digital Communication | CC | Enrolled | 4
UE24EC342AB3 | Linear Integrated Circuits | EC | Enrolled | 4
UE24EC343AB1 | Verification of Digital Systems | EC | Enrolled | 4
UE24EC351A | Computer Communication Networks | CC | Enrolled | 5
UE24EC352A | Computer Organization and Design | CC | Enrolled | 4`,
  },
  {
    id: "sample-timetable",
    title: "Class Timetable (Sample Sem-5 Grid)",
    docType: "timetable",
    fileName: "sample-timetable-sem5.txt",
    description: "Weekly grid with Break, No Schedule, Lab block & multi-elective slots",
    text: `Time Table
Class Name: Sem-5 Section: Section B
Day | 08:00 AM-09:00 AM | 09:00 AM-10:00 AM | Break | 10:30 AM-11:30 AM | 11:30 AM-12:30 PM | Break | 01:15 PM-02:15 PM | 02:15 PM-03:15 PM | 03:15 PM-04:00 PM
Monday | UE24EC352A-COMPUTER ORGANIZATION AND DESIGN F : FACULTY A | UE24EC341A-DIGITAL COMMUNICATION F : FACULTY B | Break | UE24EC343AB2-REAL TIME OPERATING SYSTEMS F : FACULTY C | No Schedule | Break | No Schedule | No Schedule | No Schedule
Tuesday | UE24EC342AB3-LINEAR INTEGRATED CIRCUITS F : FACULTY D, UE24EC342AC1-DIGITAL IMAGE PROCESSING F : FACULTY E | UE24EC342AB3-LINEAR INTEGRATED CIRCUITS F : FACULTY D, UE24EC342AC1-DIGITAL IMAGE PROCESSING F : FACULTY E | Break | UE24EC351A-COMPUTER COMMUNICATION NETWORKS F : FACULTY F | UE24EC352A-COMPUTER ORGANIZATION AND DESIGN F : FACULTY A | Break | UE24EC351A-COMPUTER COMMUNICATION NETWORKS F : FACULTY F | No Schedule | No Schedule
Thursday | No Schedule | No Schedule | Break | UE24EC341A-DIGITAL COMMUNICATION F : FACULTY B | UE24EC351A-COMPUTER COMMUNICATION NETWORKS F : FACULTY F | Break | UE24EC351A-COMPUTER COMMUNICATION NETWORKS F : FACULTY F, FACULTY G | UE24EC351A-COMPUTER COMMUNICATION NETWORKS F : FACULTY F, FACULTY G | No Schedule`,
  },
  {
    id: "sample-attendance",
    title: "My Attendance (Sample Sem-5)",
    docType: "my_attendance",
    fileName: "sample-attendance-sem5.txt",
    description: "Aggregate numerator/denominator counts & portal-rounded percentages",
    text: `My Attendance
Select Semester Sem-5
UE24EC341A Digital Communication 49/59 83
UE24EC342AB3 Linear Integrated Circuits 41/49 83
UE24EC343AB1 Verification of Digital Systems 36/42 85
UE24EC351A Computer Communication Networks 60/74 81
UE24EC352A Computer Organization and Design 68/75 90`,
  },
  {
    id: "sample-results",
    title: "Results (ISA Decimals + NA + Placeholder)",
    docType: "results",
    fileName: "sample-results-sem5.txt",
    description: "Final Results with decimals (13.5, 19.5, 24.5), ESA NA & Final ISA 0 placeholder",
    text: `Final Results
Semester : Sem-5
UE24EC351A - Computer Communication Networks
ISA 1 22 /40.0 FINAL ISA 0 ESA NA
UE24EC352A - Computer Organization and Design
ISA 1 13.5 /40.0 FINAL ISA 0 ESA NA
UE24EC341A - Digital Communication
ISA 1 23 /40.0 FINAL ISA 0 ESA NA
UE24EC342AB3 - Linear Integrated Circuits
ISA 1 19.5 /40.0 FINAL ISA 0 ESA NA
UE24EC343AB1 - Verification of Digital Systems
ISA 1 24.5 /40.0 FINAL ISA 0 ESA NA
* TAL - To be announced later`,
  },
];

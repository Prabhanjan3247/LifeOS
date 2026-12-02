import type { ConnectorProviderId, ConnectorResourceSelection } from "@/lib/connectors/types";

export interface MockConnectorDataset {
  accountEmail: string;
  accountName: string;
  resources: ConnectorResourceSelection[];
  calendarEvents: Array<{
    externalId: string;
    title: string;
    description: string;
    startOffsetDays: number;
    startHour: number;
    durationHours: number;
    location: string;
    category: "general" | "interview" | "deadline" | "study";
  }>;
  driveFiles: Array<{
    externalId: string;
    title: string;
    mimeType: string;
    folder: string;
    extractedText: string;
    summary: string;
    url: string;
  }>;
  tasks: Array<{
    externalId: string;
    title: string;
    description: string;
    dueOffsetDays: number;
    completed: boolean;
    priority: "low" | "medium" | "high";
  }>;
  githubRepos: Array<{
    externalId: string;
    name: string;
    fullName: string;
    description: string;
    language: string;
    stars: number;
    url: string;
    readmeExcerpt: string;
    openIssues: Array<{
      externalId: string;
      number: number;
      title: string;
      dueOffsetDays: number;
      url: string;
    }>;
  }>;
  gmailMessages: Array<{
    externalId: string;
    subject: string;
    from: string;
    receivedAtIso: string;
    snippet: string;
    kind: "interview" | "exam" | "receipt";
    extractedCompany?: string;
    extractedRole?: string;
    proposedDateOffsetDays?: number;
    proposedAmountMinor?: number;
  }>;
}

export const DEMO_MOCK_CONNECTORS: Partial<Record<ConnectorProviderId, MockConnectorDataset>> = {
  google_calendar: {
    accountEmail: "aarav.demo@gmail.com",
    accountName: "Aarav Sharma (Demo Google)",
    resources: [
      { id: "primary", name: "Primary Google Calendar", kind: "calendar", selected: true },
      { id: "lifeos-acad", name: "LifeOS Academic Sync", kind: "calendar", selected: true },
    ],
    calendarEvents: [
      {
        externalId: "gcal-demo-sync-1",
        title: "Placement Pre-Placement Talk (Atlassian)",
        description: "Synced from Google Calendar — Demo Sandbox",
        startOffsetDays: 2,
        startHour: 16,
        durationHours: 1.5,
        location: "MRD Auditorium",
        category: "interview",
      },
      {
        externalId: "gcal-demo-sync-2",
        title: "OS Capstone Peer Review",
        description: "Synced from Google Calendar — Demo Sandbox",
        startOffsetDays: 4,
        startHour: 14,
        durationHours: 1,
        location: "Google Meet",
        category: "study",
      },
    ],
    driveFiles: [],
    tasks: [],
    githubRepos: [],
    gmailMessages: [],
  },
  google_drive: {
    accountEmail: "aarav.demo@gmail.com",
    accountName: "Aarav Sharma (Demo Drive)",
    resources: [
      {
        id: "gdrive-demo-cn",
        name: "Computer_Networks_Unit3_Congestion_Control.md",
        kind: "file",
        selected: true,
      },
      {
        id: "gdrive-demo-dbms",
        name: "DBMS_BPlus_Trees_Revision_Notes.txt",
        kind: "file",
        selected: true,
      },
    ],
    calendarEvents: [],
    driveFiles: [
      {
        externalId: "gdrive-demo-cn",
        title: "Computer_Networks_Unit3_Congestion_Control.md",
        mimeType: "text/markdown",
        folder: "Semester 5 Notes",
        extractedText:
          "TCP Congestion Control: Slow Start doubles cwnd per RTT up to ssthresh. AIMD increases cwnd by 1 MSS per RTT and halves on 3 duplicate ACKs. RED queues detect incipient congestion early.",
        summary: "TCP Slow Start, AIMD, Fast Retransmit & RED queue management summary.",
        url: "https://drive.google.com/file/d/gdrive-demo-cn/view",
      },
      {
        externalId: "gdrive-demo-dbms",
        title: "DBMS_BPlus_Trees_Revision_Notes.txt",
        mimeType: "text/plain",
        folder: "Semester 5 Notes",
        extractedText:
          "B+ Trees store all record pointers at leaf level linked sequentially for range queries. Serializability uses precedence graphs; 2PL guarantees conflict serializability.",
        summary: "B+ Tree indexing, conflict serializability, and Two-Phase Locking notes.",
        url: "https://drive.google.com/file/d/gdrive-demo-dbms/view",
      },
    ],
    tasks: [],
    githubRepos: [],
    gmailMessages: [],
  },
  google_tasks: {
    accountEmail: "aarav.demo@gmail.com",
    accountName: "Aarav Sharma (Demo Tasks)",
    resources: [
      { id: "gtasks-acad", name: "University Assignments", kind: "task_list", selected: true },
    ],
    calendarEvents: [],
    driveFiles: [],
    tasks: [
      {
        externalId: "gtask-demo-1",
        title: "Submit CN Wireshark Packet Analysis Lab",
        description: "Imported from Google Tasks: University Assignments",
        dueOffsetDays: 3,
        completed: false,
        priority: "high",
      },
      {
        externalId: "gtask-demo-2",
        title: "Upload Linear Integrated Circuits Op-Amp Pre-Lab",
        description: "Imported from Google Tasks: University Assignments",
        dueOffsetDays: 5,
        completed: false,
        priority: "medium",
      },
    ],
    githubRepos: [],
    gmailMessages: [],
  },
  google_docs_sheets: {
    accountEmail: "aarav.demo@gmail.com",
    accountName: "Aarav Sharma (Demo Docs & Sheets)",
    resources: [
      { id: "gdocs-demo-notes", name: "OS Deadlocks Cheat Sheet (Doc)", kind: "file", selected: true },
    ],
    calendarEvents: [],
    driveFiles: [
      {
        externalId: "gdocs-demo-notes",
        title: "OS Deadlocks Cheat Sheet (Google Doc)",
        mimeType: "text/plain",
        folder: "Google Docs",
        extractedText:
          "Coffman conditions for deadlock: Mutual Exclusion, Hold and Wait, No Preemption, Circular Wait. Banker's algorithm checks safe sequences before resource allocation.",
        summary: "Operating Systems Deadlock prevention and Banker's Algorithm cheat sheet.",
        url: "https://docs.google.com/document/d/gdocs-demo-notes/edit",
      },
    ],
    tasks: [],
    githubRepos: [],
    gmailMessages: [],
  },
  gmail: {
    accountEmail: "aarav.demo@gmail.com",
    accountName: "Aarav Sharma (Demo Gmail)",
    resources: [
      { id: "gmail-placement", name: "Placement & Interview Filter", kind: "email_label", selected: true },
    ],
    calendarEvents: [],
    driveFiles: [],
    tasks: [],
    githubRepos: [],
    gmailMessages: [
      {
        externalId: "gmail-demo-int-1",
        subject: "Technical Interview Invitation — Zerodha Platform Intern",
        from: "talent@zerodha.example",
        receivedAtIso: new Date(Date.now() - 3600_000 * 6).toISOString(),
        snippet:
          "Hi Aarav, your technical interview round 1 for Platform Engineering Intern is scheduled 5 days from now at 11:00 AM IST.",
        kind: "interview",
        extractedCompany: "Zerodha",
        extractedRole: "Platform Engineering Intern",
        proposedDateOffsetDays: 5,
      },
    ],
  },
  github: {
    accountEmail: "aarav-demo@users.noreply.github.com",
    accountName: "aarav-sharma-dev",
    resources: [
      { id: "aarav/lifeos-edge", name: "aarav/lifeos-edge", kind: "repository", selected: true },
      { id: "aarav/risc-v-pipelined-cpu", name: "aarav/risc-v-pipelined-cpu", kind: "repository", selected: true },
    ],
    calendarEvents: [],
    driveFiles: [],
    tasks: [],
    githubRepos: [
      {
        externalId: "gh-repo-101",
        name: "lifeos-edge",
        fullName: "aarav/lifeos-edge",
        description: "Personal operating system with deterministic financial & academic engines",
        language: "TypeScript",
        stars: 42,
        url: "https://github.com/Prabhanjan3247/LifeOS",
        readmeExcerpt:
          "# lifeos-edge\nNext.js 15 + Supabase RLS + Tailwind workspace integrating academic planning, finance ledger, and AI workflows.",
        openIssues: [
          {
            externalId: "gh-issue-101-1",
            number: 14,
            title: "Add live OAuth webhook retry metrics badge",
            dueOffsetDays: 4,
            url: "https://github.com/Prabhanjan3247/LifeOS/issues",
          },
        ],
      },
      {
        externalId: "gh-repo-102",
        name: "risc-v-pipelined-cpu",
        fullName: "aarav/risc-v-pipelined-cpu",
        description: "5-stage pipelined RV32I processor in SystemVerilog with hazard forwarding",
        language: "SystemVerilog",
        stars: 18,
        url: "https://github.com/Prabhanjan3247/LifeOS",
        readmeExcerpt:
          "# risc-v-pipelined-cpu\nImplements EX/MEM and MEM/WB forwarding units, branch prediction, and cocotb verification.",
        openIssues: [
          {
            externalId: "gh-issue-102-1",
            number: 7,
            title: "Benchmark CPI on Dhrystone workload",
            dueOffsetDays: 6,
            url: "https://github.com/Prabhanjan3247/LifeOS/issues",
          },
        ],
      },
    ],
    gmailMessages: [],
  },
};

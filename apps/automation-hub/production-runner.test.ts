import { describe, expect, it } from "vitest";
import {
  buildBookMyShowArgs,
  buildRedBusArgs,
  runBookMyShowProduction,
  runRedBusProduction,
} from "./production-runner.js";

describe("buildRedBusArgs", () => {
  it("uses production defaults when params are empty", () => {
    const args = buildRedBusArgs({});
    expect(args).toEqual([
      "--from=Pune",
      "--to=Nagpur",
      "--date=Tomorrow",
      "--boarding=Wageshwar",
      "--dropping=Chhatrapati Square",
      "--phone=9820198201",
      "--email=rahul.booking@gmail.com",
      "--state=Maharashtra",
      "--name=Rahul Sharma",
      "--age=28",
      "--gender=Male",
    ]);
  });

  it("maps UI aliases, seat arrays, and headless flag", () => {
    const args = buildRedBusArgs({
      source: "Mumbai",
      destination: "Pune",
      travelDate: "Today",
      passengerName: "Asha Rao",
      age: 32,
      gender: "Female",
      email: "asha@example.com",
      phone: "9123456789",
      seats: ["L1", "L2"],
      headless: true,
    });

    expect(args).toContain("--from=Mumbai");
    expect(args).toContain("--to=Pune");
    expect(args).toContain("--date=Today");
    expect(args).toContain("--name=Asha Rao");
    expect(args).toContain("--age=32");
    expect(args).toContain("--gender=Female");
    expect(args).toContain("--email=asha@example.com");
    expect(args).toContain("--phone=9123456789");
    expect(args).toContain("--seats=L1,L2");
    expect(args).toContain("--headless");
  });
});

describe("buildBookMyShowArgs", () => {
  it("uses production defaults when params are empty", () => {
    const args = buildBookMyShowArgs({});
    expect(args).toEqual([
      "--city=Pune",
      "--show=Namit Malhotra's Ramayana",
      "--theater=Wakad",
      "--date=Today",
      "--maxPrice=400",
      "--seats=2",
      "--email=guest.booking@gmail.com",
      "--mobile=9820198201",
      "--holdSeconds=600",
    ]);
  });

  it("maps UI aliases and clamps payWindowSeconds between 60 and 1800", () => {
    const lowClamp = buildBookMyShowArgs({
      city: "Mumbai",
      movieQuery: "Dune",
      ticketCount: 3,
      payWindowSeconds: 10,
      headless: true,
    });
    expect(lowClamp).toContain("--city=Mumbai");
    expect(lowClamp).toContain("--show=Dune");
    expect(lowClamp).toContain("--seats=3");
    expect(lowClamp).toContain("--holdSeconds=60");
    expect(lowClamp).toContain("--headless");

    const highClamp = buildBookMyShowArgs({ payWindowSeconds: 9999 });
    expect(highClamp).toContain("--holdSeconds=1800");
  });
});

describe("runner entrypoints startup & time-awareness guard", () => {
  it("loads time-utils.cjs and rejects past dates before launching Chrome", async () => {
    const bmsLogs: string[] = [];
    await expect(
      runBookMyShowProduction({ date: "Yesterday", headless: true }, (msg) => bmsLogs.push(msg))
    ).rejects.toThrow(/exited with code 1/i);
    expect(bmsLogs.some((l) => l.includes("Cannot book for past or invalid date"))).toBe(true);

    const rbLogs: string[] = [];
    await expect(
      runRedBusProduction({ date: "Yesterday", headless: true }, (msg) => rbLogs.push(msg))
    ).rejects.toThrow(/exited with code 1/i);
    expect(rbLogs.some((l) => l.includes("Cannot book for past or invalid journey date"))).toBe(true);
  });
});

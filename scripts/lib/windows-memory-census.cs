// Same-record identity + commit counters. Windows x64 diagnostics ONLY.
// https://learn.microsoft.com/windows/win32/api/winternl/nf-winternl-ntquerysysteminformation
// https://ntdoc.m417z.com/system_process_information (CreateTime in SDK Reserved1)
// Never read another process's address space or save the system-wide list.
// The caller pins the root with GetProcessTimes before the first sample.
namespace WithinDiagnostics {
  internal sealed class MemoryCensus {
    internal struct Record {
      internal int pid, parentPid, nameOffset, nameBytes;
      internal long created, privateBytes, pagefileBytes, rssBytes;
    }
    // SYSTEM_PROCESS_INFORMATION (class 5) fixed prefix on Windows x64.
    // Refuse an unknown layout instead of reporting a partial total.
    const int HeaderSize = 256;
    readonly byte[] buffer = new byte[16 * 1024 * 1024];
    readonly Dictionary<int, Record> entries = new Dictionary<int, Record>();

    [DllImport("ntdll.dll")]
    static extern int NtQuerySystemInformation(int kind, IntPtr data, int capacity, out int returned);

    internal Dictionary<int, Record> Capture() {
      if (IntPtr.Size != 8 || !BitConverter.IsLittleEndian ||
          Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE") != "AMD64")
        throw new PlatformNotSupportedException("Unsupported Windows census ABI");
      var pin = GCHandle.Alloc(buffer, GCHandleType.Pinned);
      try {
        var data = pin.AddrOfPinnedObject();
        int bytes;
        int status = NtQuerySystemInformation(5, data, buffer.Length, out bytes);
        if (status != 0 || bytes < HeaderSize || bytes > buffer.Length)
          throw new InvalidOperationException("Windows process census unavailable: " + status);
        entries.Clear();
        int offset = 0;
        while (true) {
          if (offset > bytes - HeaderSize || entries.Count >= 65536)
            throw new InvalidOperationException("Invalid or oversized process census");
          int next = BitConverter.ToInt32(buffer, offset);
          int length = next == 0 ? bytes - offset : next;
          if (length < HeaderSize || length > bytes - offset || (next & 7) != 0)
            throw new InvalidOperationException("Invalid census record length");
          var row = new Record {
            pid = checked((int)BitConverter.ToInt64(buffer, offset + 80)),
            parentPid = checked((int)BitConverter.ToInt64(buffer, offset + 88)),
            created = BitConverter.ToInt64(buffer, offset + 32),
            rssBytes = BitConverter.ToInt64(buffer, offset + 144),
            pagefileBytes = BitConverter.ToInt64(buffer, offset + 184),
            privateBytes = BitConverter.ToInt64(buffer, offset + 200),
            nameBytes = BitConverter.ToUInt16(buffer, offset + 56)
          };
          if (row.nameBytes != 0) {
            long name = checked(BitConverter.ToInt64(buffer, offset + 64) - data.ToInt64());
            if ((row.nameBytes & 1) != 0 || name < offset + HeaderSize || name > offset + length - row.nameBytes)
              throw new InvalidOperationException("Invalid image-name bounds");
            row.nameOffset = (int)name;
          }
          if (row.pid < 0 || row.parentPid < 0) throw new InvalidOperationException("Invalid PID");
          entries.Add(row.pid, row); // Duplicate PID is an error, not a last-wins overwrite.
          if (next == 0) break;
          offset = checked(offset + next);
        }
        return entries;
      } finally { pin.Free(); }
    }

    internal ProcessRow Owned(Record record) {
      if (record.pid <= 0 || record.created <= 0 || record.privateBytes <= 0 ||
          record.pagefileBytes != record.privateBytes || record.rssBytes < 0 ||
          record.nameBytes <= 0 || record.nameBytes > 520)
        throw new InvalidOperationException("Invalid census counters or identity for owned PID " + record.pid);
      return new ProcessRow {
        pid = record.pid, parentPid = record.parentPid, creationFileTime = record.created.ToString(),
        createdAt = DateTime.FromFileTimeUtc(record.created).ToString("o"),
        privateBytes = record.privateBytes, rssBytes = record.rssBytes,
        executableName = System.Text.Encoding.Unicode.GetString(buffer, record.nameOffset, record.nameBytes)
      };
    }
  }
}

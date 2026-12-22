"""Regression tests for the playlist evidence checks."""
import unittest

from playlist import check_trace


class PlaylistTraceTest(unittest.TestCase):
    def setUp(self):
        self.trace = [
            dict(time=i, event=name, visibility='hidden', state='running', position=pos, events=['bass'])
            for i, (name, pos) in enumerate([('visibility', 0), ('tick', 0), ('tick', 1), ('end', 1)])
        ]

    def test_out_of_order_delivery(self):
        check_trace(self.trace[::-1], 2, True)

    def test_incomplete_playback(self):
        for trace in [[], self.trace[:-1], self.trace[2:], self.trace[:2] + self.trace[3:]]:
            with self.assertRaises(SystemExit):
                check_trace(trace, 2, True)

    def test_reject_interruption_before_resume(self):
        for change in [dict(event='context', state='suspended'), dict(event='visibility', visibility='visible')]:
            with self.assertRaises(SystemExit):
                check_trace(self.trace + [dict(self.trace[1], time=1.5, **change)], 2, True)

    def test_reject_skips_and_holds(self):
        for event in ['skip', 'waiting']:
            self.trace[-1]['events'] = [event]
            with self.assertRaises(SystemExit):
                check_trace(self.trace, 2, True)


if __name__ == '__main__':
    unittest.main()

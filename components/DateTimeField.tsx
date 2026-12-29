import React from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';

interface DateTimeFieldProps {
  value: Date;
  onChange: (date: Date) => void;
}

// The picker's "datetime" mode only exists on iOS. On Android, ask for the date
// and then the time in two separate dialogs.
const DateTimeField = ({ value, onChange }: DateTimeFieldProps) => {
  if (Platform.OS === 'ios') {
    return (
      <DateTimePicker
        value={value}
        mode="datetime"
        onChange={(_, selected) => selected && onChange(selected)}
      />
    );
  }

  const pickTime = (day: Date) => {
    DateTimePickerAndroid.open({
      value,
      mode: 'time',
      onChange: (event, time) => {
        if (event.type !== 'set' || !time) return;
        const result = new Date(day);
        result.setHours(time.getHours(), time.getMinutes(), 0, 0);
        onChange(result);
      },
    });
  };

  const pickDate = () => {
    DateTimePickerAndroid.open({
      value,
      mode: 'date',
      onChange: (event, day) => {
        if (event.type === 'set' && day) pickTime(day);
      },
    });
  };

  return (
    <TouchableOpacity style={styles.button} onPress={pickDate}>
      <Text style={styles.text}>
        {value.toLocaleDateString()} at {value.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
      </Text>
      <Ionicons name="calendar-outline" size={24} color="#666" />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
  },
  text: {
    fontSize: 16,
    color: '#333',
  },
});

export default DateTimeField;
